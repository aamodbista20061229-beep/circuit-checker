import type { CircuitComponent, CircuitDocument, Junction, WireConnection } from "../types/circuit";
import type {
  ProjectDocument,
  CircuitGroup,
  ProjectBackendSyncMetadata,
  ArchivedProjectSummary,
} from "../types/project";
import { createEmptyProjectDocument } from "../types/project";

const DB_NAME = "CircuitCheckerDB";
const DB_VERSION = 1;
const STORE_NAME = "projects";
const ACTIVE_PROJECT_KEY = "active_project";
const ARCHIVE_PREFIX = "archived_";

/**
 * Opens or initializes the IndexedDB database.
 */
export function openProjectDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB is not available in this environment."));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error || new Error("Failed to open IndexedDB"));
    };
  });
}

/**
 * Normalizes any loaded data into a valid ProjectDocument.
 * Supports legacy raw CircuitDocument migration, missing presentation groups, sync metadata preservation, and malformed fields.
 */
export function normalizeProjectDocument(
  raw: unknown,
  fallbackCircuit: CircuitDocument,
): ProjectDocument {
  if (!raw || typeof raw !== "object") {
    return createEmptyProjectDocument(fallbackCircuit);
  }

  const obj = raw as Record<string, unknown>;

  // Check if raw is already a ProjectDocument
  if (obj.project && typeof obj.project === "object" && obj.circuit && typeof obj.circuit === "object") {
    const circuitObj = obj.circuit as CircuitDocument;
    const presentationObj = (obj.presentation && typeof obj.presentation === "object"
      ? obj.presentation
      : { groups: [] }) as { groups?: unknown[] };

    const validGroups: CircuitGroup[] = [];
    if (Array.isArray(presentationObj.groups)) {
      for (const g of presentationObj.groups) {
        if (
          g &&
          typeof g === "object" &&
          typeof (g as CircuitGroup).id === "string" &&
          typeof (g as CircuitGroup).name === "string" &&
          Array.isArray((g as CircuitGroup).memberIds)
        ) {
          validGroups.push({
            id: (g as CircuitGroup).id,
            name: (g as CircuitGroup).name,
            memberIds: [...(g as CircuitGroup).memberIds],
          });
        }
      }
    }

    const projMeta = obj.project as Record<string, unknown>;

    // Preserve sync metadata if valid
    let validSync: ProjectBackendSyncMetadata | undefined = undefined;
    if (obj.sync && typeof obj.sync === "object") {
      const s = obj.sync as Record<string, unknown>;
      if (
        typeof s.backendProjectId === "string" &&
        typeof s.workspaceId === "string" &&
        typeof s.backendRevision === "number"
      ) {
        validSync = {
          backendProjectId: s.backendProjectId,
          workspaceId: s.workspaceId,
          backendRevision: s.backendRevision,
          effectiveRole:
            s.effectiveRole === "owner" || s.effectiveRole === "editor" || s.effectiveRole === "viewer"
              ? s.effectiveRole
              : undefined,
          lastSyncedAt: typeof s.lastSyncedAt === "string" ? s.lastSyncedAt : new Date().toISOString(),
          hasUnsyncedWork: typeof s.hasUnsyncedWork === "boolean" ? s.hasUnsyncedWork : false,
        };
      }
    }

    // Preserve archive metadata if present
    let validArchiveMeta: ArchivedProjectSummary | undefined = undefined;
    if (obj.archiveMetadata && typeof obj.archiveMetadata === "object") {
      const a = obj.archiveMetadata as Record<string, unknown>;
      if (
        typeof a.archiveKey === "string" &&
        typeof a.originalProjectId === "string" &&
        typeof a.name === "string"
      ) {
        validArchiveMeta = {
          archiveKey: a.archiveKey,
          originalProjectId: a.originalProjectId,
          name: a.name,
          archivedAt: typeof a.archivedAt === "string" ? a.archivedAt : new Date().toISOString(),
          reason: (a.reason as ArchivedProjectSummary["reason"]) || "user_manual",
          hasUnsyncedWork: typeof a.hasUnsyncedWork === "boolean" ? a.hasUnsyncedWork : false,
        };
      }
    }

    return {
      schema_version: "1.0",
      project: {
        id: typeof projMeta.id === "string" ? projMeta.id : circuitObj.circuit_id || "proj_default",
        name: typeof projMeta.name === "string" ? projMeta.name : "Untitled Circuit",
        createdAt: typeof projMeta.createdAt === "string" ? projMeta.createdAt : new Date().toISOString(),
        updatedAt: typeof projMeta.updatedAt === "string" ? projMeta.updatedAt : new Date().toISOString(),
        description: typeof projMeta.description === "string" ? projMeta.description : null,
      },
      circuit: circuitObj,
      presentation: {
        groups: validGroups,
      },
      ...(validSync ? { sync: validSync } : {}),
      ...(validArchiveMeta ? { archiveMetadata: validArchiveMeta } : {}),
    };
  }

  // Check if raw is a legacy CircuitDocument (has components, connections, junctions, analysis)
  if (Array.isArray(obj.components) && Array.isArray(obj.connections) && Array.isArray(obj.junctions)) {
    const legacyCircuit = obj as unknown as CircuitDocument;
    return {
      schema_version: "1.0",
      project: {
        id: legacyCircuit.circuit_id || "legacy_project",
        name: legacyCircuit.metadata?.name || "Recovered Circuit",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        description: legacyCircuit.metadata?.description ?? null,
      },
      circuit: legacyCircuit,
      presentation: {
        groups: [],
      },
    };
  }

  // Attempt partial recovery if components array is recoverable
  if (Array.isArray(obj.components)) {
    console.warn("Recovering partially malformed project document from storage.");
    const recoveredCircuit: CircuitDocument = {
      ...fallbackCircuit,
      components: obj.components as CircuitComponent[],
      connections: Array.isArray(obj.connections) ? (obj.connections as WireConnection[]) : [],
      junctions: Array.isArray(obj.junctions) ? (obj.junctions as Junction[]) : [],
    };
    return createEmptyProjectDocument(recoveredCircuit);
  }

  // Fallback only when data is completely unrecoverable
  console.warn("Unrecoverable document in storage; using fallback template.");
  return createEmptyProjectDocument(fallbackCircuit);
}

/**
 * Saves a ProjectDocument to IndexedDB as the active project.
 * Resolves only upon transaction oncomplete for durability.
 */
export async function saveActiveProject(projectDoc: ProjectDocument): Promise<void> {
  const db = await openProjectDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const updatedDoc: ProjectDocument = {
      ...projectDoc,
      project: {
        ...projectDoc.project,
        updatedAt: new Date().toISOString(),
      },
    };

    store.put(updatedDoc, ACTIVE_PROJECT_KEY);

    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Failed to save project"));
    transaction.onabort = () => reject(new Error("Transaction aborted"));
  });
}

/**
 * Loads the active ProjectDocument from IndexedDB.
 * Returns null if no project has been saved yet.
 */
export async function loadActiveProject(fallbackCircuit: CircuitDocument): Promise<ProjectDocument | null> {
  try {
    const db = await openProjectDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(ACTIVE_PROJECT_KEY);

      request.onsuccess = () => {
        if (!request.result) {
          resolve(null);
          return;
        }
        try {
          const doc = normalizeProjectDocument(request.result, fallbackCircuit);
          resolve(doc);
        } catch {
          resolve(null);
        }
      };

      request.onerror = () => reject(request.error || new Error("Failed to load project"));
    });
  } catch {
    return null;
  }
}

/**
 * Generates a collision-resistant archive key.
 */
function generateArchiveKey(projectId: string): string {
  const timestamp = Date.now();
  const rand = typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, "");
  return `${ARCHIVE_PREFIX}${safeId}_${timestamp}_${rand}`;
}

/**
 * Evaluates whether a project document represents an active local-only or unsynced draft
 * that must be preserved to archive before being replaced by another project or an empty project.
 *
 * Rules:
 * 1. Must be a non-null document.
 * 2. If opening the exact same destination project, replacement of a different project does not occur.
 * 3. Must have meaningful user circuit content (components or connections).
 * 4. Must be unsynced (no backend sync metadata, or hasUnsyncedWork is true).
 * An unchanged, safely synchronized project document is not archived unnecessarily.
 */
export function shouldArchiveBeforeReplacement(
  doc: ProjectDocument | null | undefined,
  destinationProjectId?: string
): boolean {
  if (!doc) return false;

  // If opening the exact same remote project, it is not a replacement of a different project
  if (destinationProjectId && doc.sync?.backendProjectId === destinationProjectId) {
    return false;
  }

  // Check for non-empty circuit content
  const hasContent =
    (Array.isArray(doc.circuit?.components) && doc.circuit.components.length > 0) ||
    (Array.isArray(doc.circuit?.connections) && doc.circuit.connections.length > 0);

  if (!hasContent) {
    return false;
  }

  // If there is no sync metadata (pure local-only / guest draft), or it has unsynced local work
  const isUnsynced = !doc.sync || !!doc.sync.hasUnsyncedWork;
  return isUnsynced;
}

/**
 * Preserves the active project document to archive if needed before replacement.
 * Durability guarantee: Waits for archive transaction completion.
 * If archiving fails, throws an error so caller can abort replacement.
 */
export async function preserveDraftBeforeReplacement(
  doc: ProjectDocument | null | undefined,
  destinationProjectId?: string
): Promise<string | null> {
  if (shouldArchiveBeforeReplacement(doc, destinationProjectId)) {
    return archiveCurrentProject(doc!, "pre_remote_open");
  }
  return null;
}

/**
 * Atomically archives the current project document to IndexedDB with a dedicated key.
 * Durability guarantee: waits for transaction.oncomplete before resolving.
 * If this fails, the caller MUST NOT overwrite the active project.
 */
export async function archiveCurrentProject(
  doc: ProjectDocument,
  reason: ArchivedProjectSummary["reason"] = "user_manual"
): Promise<string> {
  const db = await openProjectDatabase();
  const archiveKey = generateArchiveKey(doc.project.id);
  const now = new Date().toISOString();

  // Determine if there is unsynced work
  // A local project without sync metadata, or a project marked hasUnsyncedWork, is unsynced.
  const hasUnsyncedWork = doc.sync ? !!doc.sync.hasUnsyncedWork : true;

  const archiveMetadata: ArchivedProjectSummary = {
    archiveKey,
    originalProjectId: doc.project.id,
    name: doc.project.name,
    archivedAt: now,
    reason,
    hasUnsyncedWork,
  };

  const archivedDoc: ProjectDocument = {
    ...doc,
    archiveMetadata,
  };

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    store.put(archivedDoc, archiveKey);

    transaction.oncomplete = () => resolve(archiveKey);
    transaction.onerror = () => reject(transaction.error || new Error("Failed to archive project"));
    transaction.onabort = () => reject(new Error("Archive transaction aborted"));
  });
}

/**
 * Lists all archived projects stored in IndexedDB.
 */
export async function listArchivedProjects(): Promise<ArchivedProjectSummary[]> {
  try {
    const db = await openProjectDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const archives: ArchivedProjectSummary[] = [];

      // Open a cursor to inspect all keys
      const cursorReq = store.openCursor();

      cursorReq.onsuccess = (event) => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
        if (cursor) {
          const key = String(cursor.key);
          if (key.startsWith(ARCHIVE_PREFIX)) {
            const val = cursor.value as ProjectDocument;
            if (val && val.archiveMetadata) {
              archives.push(val.archiveMetadata);
            } else if (val && val.project) {
              archives.push({
                archiveKey: key,
                originalProjectId: val.project.id,
                name: val.project.name,
                archivedAt: val.project.updatedAt || new Date().toISOString(),
                reason: "user_manual",
                hasUnsyncedWork: val.sync ? !!val.sync.hasUnsyncedWork : true,
              });
            }
          }
          cursor.continue();
        } else {
          // Sort descending by archivedAt
          archives.sort((a, b) => new Date(b.archivedAt).getTime() - new Date(a.archivedAt).getTime());
          resolve(archives);
        }
      };

      cursorReq.onerror = () => reject(cursorReq.error || new Error("Failed to list archives"));
    });
  } catch {
    return [];
  }
}

/**
 * Restores an archived ProjectDocument by archiveKey.
 */
export async function restoreArchivedProject(
  archiveKey: string,
  fallbackCircuit: CircuitDocument
): Promise<ProjectDocument | null> {
  try {
    const db = await openProjectDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(archiveKey);

      request.onsuccess = () => {
        if (!request.result) {
          resolve(null);
          return;
        }
        try {
          const doc = normalizeProjectDocument(request.result, fallbackCircuit);
          resolve(doc);
        } catch {
          resolve(null);
        }
      };

      request.onerror = () => reject(request.error || new Error("Failed to restore archived project"));
    });
  } catch {
    return null;
  }
}

/**
 * Permanently deletes an archived project by archiveKey.
 */
export async function deleteArchivedProject(archiveKey: string): Promise<void> {
  const db = await openProjectDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    store.delete(archiveKey);

    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Failed to delete archive"));
    transaction.onabort = () => reject(new Error("Delete archive transaction aborted"));
  });
}

/**
 * Prunes old archives beyond a threshold, NEVER pruning archives with hasUnsyncedWork: true.
 */
export async function pruneArchivedProjects(keepLimit = 20): Promise<number> {
  const archives = await listArchivedProjects();
  // Filter for safe to prune (hasUnsyncedWork is false)
  const prunable = archives.filter((a) => !a.hasUnsyncedWork);

  if (prunable.length <= keepLimit) {
    return 0;
  }

  // Oldest first
  const toDelete = prunable.slice(keepLimit);
  let deletedCount = 0;
  for (const archive of toDelete) {
    try {
      await deleteArchivedProject(archive.archiveKey);
      deletedCount++;
    } catch {
      // Continue pruning others
    }
  }

  return deletedCount;
}
