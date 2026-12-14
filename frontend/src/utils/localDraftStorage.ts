/**
 * IndexedDB draft backup storage and fallback file export for conflict/timeout resilience.
 */

import type { CircuitDocument } from "../types/circuit";
import { canonicalJsonStringify } from "./canonicalJson";

export interface DraftRecord {
  id: string;
  projectId: string;
  revision: number;
  circuit: CircuitDocument;
  timestamp: string;
  errorReason?: string;
}

const DB_NAME = "circuit_checker_storage";
const STORE_NAME = "circuit_local_drafts";
const DB_VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not supported in this environment"));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("by_project", "projectId", { unique: false });
        store.createIndex("by_timestamp", "timestamp", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Persists an emergency backup of the current circuit draft to IndexedDB.
 */
export async function saveDraftBackup(
  projectId: string,
  circuit: CircuitDocument,
  revision: number,
  errorReason?: string
): Promise<void> {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const record: DraftRecord = {
        id: `${projectId}_${Date.now()}`,
        projectId,
        revision,
        circuit,
        timestamp: new Date().toISOString(),
        errorReason,
      };
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn("Failed to persist draft backup to IndexedDB:", err);
  }
}

/**
 * Triggers a browser download of the circuit document as a JSON file.
 */
export function exportDraftAsFile(circuit: CircuitDocument, projectId?: string): void {
  try {
    const content = canonicalJsonStringify(circuit);
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
    a.href = url;
    a.download = `circuit-draft-${projectId || "local"}-${timestamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("Failed to export circuit draft to file:", err);
  }
}
