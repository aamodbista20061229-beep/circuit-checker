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

export interface ProjectDocument {
  schema_version: "1.0";
  project: ProjectMetadata;
  circuit: CircuitDocument;
  presentation: PresentationMetadata;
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
