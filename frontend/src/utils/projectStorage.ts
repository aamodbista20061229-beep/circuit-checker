import type { CircuitComponent, CircuitDocument, Junction, WireConnection } from "../types/circuit";
import type { ProjectDocument, CircuitGroup } from "../types/project";
import { createEmptyProjectDocument } from "../types/project";

const DB_NAME = "CircuitCheckerDB";
const DB_VERSION = 1;
const STORE_NAME = "projects";
const ACTIVE_PROJECT_KEY = "active_project";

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
 * Supports legacy raw CircuitDocument migration, missing presentation groups, and malformed fields.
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
    };
  }

  // Check if raw is a legacy CircuitDocument (has components, connections, junctions, analysis)
  if (Array.isArray(obj.components) && Array.isArray(obj.connections) && Array.isArray(obj.junctions)) {
    // Preserve all legacy data and wrap into a ProjectDocument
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

    const request = store.put(updatedDoc, ACTIVE_PROJECT_KEY);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error || new Error("Failed to save project"));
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
    // If IndexedDB fails or is unavailable, return null safely without throwing
    return null;
  }
}
