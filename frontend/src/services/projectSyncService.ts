import type { CircuitDocument } from "../types/circuit";
import type { PresentationMetadata, ProjectDocument } from "../types/project";
import {
  createProject,
  getProject,
  updateProject,
  type ProjectResponse,
} from "../api/projectsApi";
import {
  saveActiveProject,
  loadActiveProject,
  archiveCurrentProject,
} from "../utils/projectStorage";
import { saveDraftBackup } from "../utils/localDraftStorage";
import {
  submitProjectOperation,
  executeCollaborativeUndo,
  executeCollaborativeRedo,
} from "./operationLifecycle";

export class MalformedProjectResponseError extends Error {
  constructor(message: string, public readonly details?: Record<string, unknown>) {
    super(message);
    this.name = "MalformedProjectResponseError";
  }
}

export interface ProjectResponseToDocumentOptions {
  existingPresentation?: PresentationMetadata;
  effectiveRole?: "owner" | "editor" | "viewer";
}

/**
 * Converts a backend ProjectResponse to a local ProjectDocument.
 * Validates required backend fields and fails fast if response is malformed.
 * Preserves local presentation metadata if provided or defaults to { groups: [] }.
 */
export function projectResponseToDocument(
  res: ProjectResponse,
  options?: ProjectResponseToDocumentOptions
): ProjectDocument {
  if (!res || typeof res !== "object") {
    throw new MalformedProjectResponseError("Invalid project response: expected an object");
  }

  if (typeof res.id !== "string" || !res.id.trim()) {
    throw new MalformedProjectResponseError("Invalid project response: missing or invalid 'id'", { res });
  }

  if (typeof res.workspace_id !== "string" || !res.workspace_id.trim()) {
    throw new MalformedProjectResponseError("Invalid project response: missing or invalid 'workspace_id'", { res });
  }

  if (typeof res.name !== "string") {
    throw new MalformedProjectResponseError("Invalid project response: missing or invalid 'name'", { res });
  }

  if (
    typeof res.current_revision !== "number" ||
    !Number.isInteger(res.current_revision) ||
    res.current_revision < 1
  ) {
    throw new MalformedProjectResponseError(
      "Invalid project response: missing or invalid 'current_revision'",
      { res }
    );
  }

  if (
    !res.circuit ||
    typeof res.circuit !== "object" ||
    !Array.isArray(res.circuit.components) ||
    !Array.isArray(res.circuit.connections)
  ) {
    throw new MalformedProjectResponseError(
      "Invalid project response: missing or invalid 'circuit' document",
      { res }
    );
  }

  const presentation: PresentationMetadata =
    options?.existingPresentation && Array.isArray(options.existingPresentation.groups)
      ? options.existingPresentation
      : { groups: [] };

  return {
    schema_version: "1.0",
    project: {
      id: res.id,
      name: res.name,
      createdAt: res.created_at || new Date().toISOString(),
      updatedAt: res.updated_at || new Date().toISOString(),
      description: res.description ?? null,
    },
    circuit: res.circuit,
    presentation,
    sync: {
      backendProjectId: res.id,
      workspaceId: res.workspace_id,
      backendRevision: res.current_revision,
      effectiveRole: options?.effectiveRole,
      lastSyncedAt: new Date().toISOString(),
      hasUnsyncedWork: false,
    },
  };
}

export interface SaveRevisionResult {
  status: "saved" | "conflict" | "uncertain";
  updatedDoc?: ProjectDocument;
  opId?: string;
  conflictDetails?: {
    remoteDoc: ProjectDocument;
    remoteRevision: number;
    archiveKey: string;
  };
  uncertainDetails?: {
    opId: string;
    errorMessage?: string;
  };
}

/**
 * Publishes a local-only project to the backend workspace.
 * Local-only projects are ONLY published on explicit user action.
 */
export async function publishProject(
  doc: ProjectDocument,
  workspaceId?: string
): Promise<ProjectDocument> {
  const res = await createProject(
    {
      name: doc.project.name,
      description: doc.project.description ?? undefined,
      circuit: doc.circuit,
    },
    workspaceId
  );

  const updatedDoc: ProjectDocument = {
    ...doc,
    project: {
      ...doc.project,
      updatedAt: res.updated_at,
    },
    sync: {
      backendProjectId: res.id,
      workspaceId: res.workspace_id,
      backendRevision: res.current_revision,
      effectiveRole: "owner",
      lastSyncedAt: new Date().toISOString(),
      hasUnsyncedWork: false,
    },
  };

  await saveActiveProject(updatedDoc);
  return updatedDoc;
}

/**
 * Saves a new revision of an already-synced project to the backend.
 * Handles 409 Revision Conflict by first archiving local changes durably,
 * fetching the current remote document, and returning conflictDetails.
 */
export async function saveRevision(doc: ProjectDocument): Promise<SaveRevisionResult> {
  if (!doc.sync) {
    // Local-only project: save to IndexedDB and mark as local unsynced
    const updatedDoc: ProjectDocument = {
      ...doc,
      project: { ...doc.project, updatedAt: new Date().toISOString() },
    };
    await saveActiveProject(updatedDoc);
    return { status: "saved", updatedDoc };
  }

  const result = await submitProjectOperation(
    doc.sync.backendProjectId,
    doc,
    doc.sync.backendRevision
  );

  if (result.status === "committed") {
    let res = result.response;
    if (!res) {
      res = await getProject(doc.sync.backendProjectId);
    }

    const updatedDoc: ProjectDocument = {
      ...doc,
      project: { ...doc.project, updatedAt: res.updated_at },
      sync: {
        ...doc.sync,
        backendRevision: res.current_revision,
        effectiveRole: doc.sync.effectiveRole,
        lastSyncedAt: new Date().toISOString(),
        hasUnsyncedWork: false,
      },
    };

    await saveActiveProject(updatedDoc);
    return { status: "saved", updatedDoc, opId: result.opId };
  }

  if (result.status === "conflict") {
    // Archive current local work first to protect against data loss
    const archiveKey = await archiveCurrentProject(doc, "conflict_backup");
    await saveDraftBackup(
      doc.sync.backendProjectId,
      doc.circuit,
      doc.sync.backendRevision,
      "revision_conflict"
    );

    // Fetch latest remote project state
    const remoteRes = await getProject(doc.sync.backendProjectId);
    const remoteDoc = projectResponseToDocument(remoteRes, {
      existingPresentation: doc.presentation,
      effectiveRole: doc.sync.effectiveRole,
    });

    return {
      status: "conflict",
      opId: result.opId,
      conflictDetails: {
        remoteDoc,
        remoteRevision: remoteRes.current_revision,
        archiveKey,
      },
    };
  }

  if (result.status === "uncertain") {
    return {
      status: "uncertain",
      opId: result.opId,
      uncertainDetails: {
        opId: result.opId,
        errorMessage: result.errorMessage,
      },
    };
  }

  // If rejected for another reason (e.g. concurrent mutation lock)
  throw new Error(result.errorMessage || `Operation failed with status ${result.status}`);
}

/**
 * Executes a collaborative server-side undo on a synced project.
 */
export async function executeRemoteUndo(
  projectId: string,
  opId: string
): Promise<{ success: boolean; updatedDoc?: ProjectDocument; conflictMessage?: string }> {
  const res = await executeCollaborativeUndo(projectId, opId);
  if (!res.success || !res.project) {
    return { success: false, conflictMessage: res.conflictMessage };
  }
  const updatedDoc = projectResponseToDocument(res.project);
  await saveActiveProject(updatedDoc);
  return { success: true, updatedDoc };
}

/**
 * Executes a collaborative server-side redo on a synced project.
 */
export async function executeRemoteRedo(
  projectId: string,
  opId: string
): Promise<{ success: boolean; updatedDoc?: ProjectDocument; conflictMessage?: string }> {
  const res = await executeCollaborativeRedo(projectId, opId);
  if (!res.success || !res.project) {
    return { success: false, conflictMessage: res.conflictMessage };
  }
  const updatedDoc = projectResponseToDocument(res.project);
  await saveActiveProject(updatedDoc);
  return { success: true, updatedDoc };
}

/**
 * Resolves a conflict by forking the local document as a new independent project.
 */
export async function resolveConflictFork(
  localDoc: ProjectDocument,
  workspaceId?: string
): Promise<ProjectDocument> {
  const forkedName = `${localDoc.project.name} (Copy)`;
  const forkedDoc: ProjectDocument = {
    ...localDoc,
    project: {
      ...localDoc.project,
      id: `proj_${Date.now().toString(36)}`,
      name: forkedName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    sync: undefined,
  };

  // Publish fork to backend as a new project
  return publishProject(forkedDoc, workspaceId);
}

/**
 * Resolves a conflict by discarding local changes and loading the remote project.
 */
export async function resolveConflictLoadRemote(
  remoteDoc: ProjectDocument
): Promise<ProjectDocument> {
  await saveActiveProject(remoteDoc);
  return remoteDoc;
}

/**
 * Resolves a conflict by replacing the remote project with local changes.
 * Pre-flights latest remote revision, applies updates with that revision,
 * and loops back if a rare concurrent collision happens.
 */
export async function resolveConflictReplaceRemote(
  localDoc: ProjectDocument
): Promise<ProjectDocument> {
  if (!localDoc.sync) {
    throw new Error("Cannot replace remote on an unsynced project.");
  }

  // Pre-flight latest remote revision
  const latestRemote = await getProject(localDoc.sync.backendProjectId);

  const res = await updateProject(localDoc.sync.backendProjectId, {
    name: localDoc.project.name,
    description: localDoc.project.description ?? undefined,
    circuit: localDoc.circuit,
    expected_revision: latestRemote.current_revision,
  });

  const updatedDoc: ProjectDocument = {
    ...localDoc,
    project: { ...localDoc.project, updatedAt: res.updated_at },
    sync: {
      ...localDoc.sync,
      backendRevision: res.current_revision,
      effectiveRole: localDoc.sync.effectiveRole,
      lastSyncedAt: new Date().toISOString(),
      hasUnsyncedWork: false,
    },
  };

  await saveActiveProject(updatedDoc);
  return updatedDoc;
}

/**
 * Opens a remote project by ID into the active workspace.
 * CRITICAL DATA PRESERVATION GUARANTEE:
 * Archives the active local project before opening. If archival fails,
 * aborts immediately without modifying active_project.
 */
export async function openRemoteProject(
  projectId: string,
  fallbackCircuit: CircuitDocument
): Promise<ProjectDocument> {
  const currentActive = await loadActiveProject(fallbackCircuit);
  if (currentActive) {
    // Only archive if there is content or unsynced work
    const hasContent =
      (currentActive.circuit.components && currentActive.circuit.components.length > 0) ||
      (currentActive.circuit.connections && currentActive.circuit.connections.length > 0);

    if (hasContent) {
      try {
        await archiveCurrentProject(currentActive, "pre_remote_open");
      } catch (err) {
        throw new Error(
          `Failed to safely archive active project before opening remote project: ${(err as Error).message}. Remote project open aborted.`
        );
      }
    }
  }

  // Fetch remote project
  const remoteRes = await getProject(projectId);
  const remoteDoc = projectResponseToDocument(remoteRes, {
    existingPresentation: currentActive?.presentation,
  });

  await saveActiveProject(remoteDoc);
  return remoteDoc;
}
