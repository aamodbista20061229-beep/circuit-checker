import type { CircuitDocument } from "./circuit";

export interface CircuitGroup {
  id: string;
  name: string;
  memberIds: string[]; // component IDs, junction IDs, and/or wire IDs
}

export interface PresentationMetadata {
  groups: CircuitGroup[];
}

export interface ProjectMetadata {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  description?: string | null;
}

export interface ProjectBackendSyncMetadata {
  backendProjectId: string;
  workspaceId: string;
  backendRevision: number;
  effectiveRole?: "owner" | "editor" | "viewer";
  lastSyncedAt: string;
  hasUnsyncedWork?: boolean;
}

export interface ArchivedProjectSummary {
  archiveKey: string;
  originalProjectId: string;
  name: string;
  archivedAt: string;
  reason: "pre_remote_open" | "conflict_backup" | "user_manual" | "migration";
  hasUnsyncedWork: boolean;
}

export interface ProjectDocument {
  schema_version: "1.0";
  project: ProjectMetadata;
  circuit: CircuitDocument;
  presentation: PresentationMetadata;
  sync?: ProjectBackendSyncMetadata;
  archiveMetadata?: ArchivedProjectSummary;
}

export function createEmptyProjectDocument(
  circuit: CircuitDocument,
  name = "Untitled Circuit",
): ProjectDocument {
  const now = new Date().toISOString();
  return {
    schema_version: "1.0",
    project: {
      id: circuit.circuit_id || `proj_${Date.now().toString(36)}`,
      name: circuit.metadata?.name || name,
      createdAt: now,
      updatedAt: now,
      description: circuit.metadata?.description ?? null,
    },
    circuit,
    presentation: {
      groups: [],
    },
  };
}
