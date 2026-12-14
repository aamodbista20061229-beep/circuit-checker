/**
 * Operation Lifecycle Management for Collaborative Circuit Editing.
 * Handles operation state transitions (PENDING, COMMITTED, REJECTED, UNCERTAIN),
 * idempotent deduplication, stable op_id generation, and timeout reconciliation.
 */

import type { CircuitDocument } from "../types/circuit";
import type { ProjectDocument } from "../types/project";
import {
  updateProject,
  reconcileProjectOperation,
  undoProjectOperation,
  redoProjectOperation,
  type ProjectResponse,
  type OperationReconcileResponse,
} from "../api/projectsApi";
import { ApiClientError } from "../api/client";
import { saveDraftBackup } from "../utils/localDraftStorage";

export type OperationLifecycleState = "PENDING" | "COMMITTED" | "REJECTED" | "UNCERTAIN";

export interface OperationRecord {
  opId: string;
  projectId: string;
  clientId: string;
  baseRevision: number;
  state: OperationLifecycleState;
  startedAt: number;
  resultRevision?: number;
  errorCode?: string;
  circuit: CircuitDocument;
}

// In-memory active operation registry to prevent duplicate concurrent submissions
const activeOperations = new Map<string, OperationRecord>();
const activeProjectLocks = new Set<string>();

/**
 * Returns a persistent or session-stable client identifier.
 */
export function getClientId(): string {
  try {
    let cid = sessionStorage.getItem("circuit_checker_client_id");
    if (!cid) {
      cid = `client_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      sessionStorage.setItem("circuit_checker_client_id", cid);
    }
    return cid;
  } catch {
    return "browser_client";
  }
}

/**
 * Generates a stable UUID v4 for client mutations.
 */
export function generateOpId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface SubmitOperationOptions {
  opId?: string;
  clientId?: string;
  onStateChange?: (state: OperationLifecycleState, record: OperationRecord) => void;
}

export interface SubmitOperationResult {
  status: "committed" | "conflict" | "uncertain" | "rejected";
  response?: ProjectResponse;
  resultRevision?: number;
  errorCode?: string;
  errorMessage?: string;
  opId: string;
}

/**
 * Submits a project mutation through the robust operation lifecycle.
 * Deduplicates in-flight operations, tracks lifecycle states, and triggers
 * atomic reconciliation without generating a new op_id on network timeout.
 */
export async function submitProjectOperation(
  projectId: string,
  doc: ProjectDocument,
  expectedRevision: number,
  options?: SubmitOperationOptions
): Promise<SubmitOperationResult> {
  const opId = options?.opId || generateOpId();
  const clientId = options?.clientId || getClientId();

  // Concurrency check: prevent duplicate submissions for the same project/op
  if (activeProjectLocks.has(projectId)) {
    return {
      status: "rejected",
      opId,
      errorCode: "CONCURRENT_MUTATION_IN_FLIGHT",
      errorMessage: "Another mutation is currently in flight for this project.",
    };
  }

  const record: OperationRecord = {
    opId,
    projectId,
    clientId,
    baseRevision: expectedRevision,
    state: "PENDING",
    startedAt: Date.now(),
    circuit: doc.circuit,
  };

  activeOperations.set(opId, record);
  activeProjectLocks.add(projectId);
  options?.onStateChange?.("PENDING", record);

  try {
    const res = await updateProject(projectId, {
      name: doc.project.name,
      description: doc.project.description ?? undefined,
      circuit: doc.circuit,
      expected_revision: expectedRevision,
      op_id: opId,
      client_id: clientId,
    });

    record.state = "COMMITTED";
    record.resultRevision = res.current_revision;
    options?.onStateChange?.("COMMITTED", record);

    return {
      status: "committed",
      response: res,
      resultRevision: res.current_revision,
      opId,
    };
  } catch (error) {
    // 1. Revision / Precondition Conflict (HTTP 409)
    if (
      error instanceof ApiClientError &&
      (error.statusCode === 409 || (error as any).status === 409 || error.isRevisionConflict)
    ) {
      record.state = "REJECTED";
      record.errorCode = error.code || "CONFLICT";
      options?.onStateChange?.("REJECTED", record);

      // Preserve local draft before any recovery
      await saveDraftBackup(projectId, doc.circuit, expectedRevision, "revision_conflict");

      return {
        status: "conflict",
        opId,
        errorCode: error.code || "REVISION_CONFLICT",
        errorMessage: error.message,
      };
    }

    // 2. Network drop, timeout, or ambiguous transport failure
    const isNetworkOrTimeout =
      !(error instanceof ApiClientError) ||
      error.statusCode === 504 ||
      error.statusCode === 503 ||
      error.statusCode === 502 ||
      error.statusCode === 0 ||
      error.message?.toLowerCase().includes("network") ||
      error.message?.toLowerCase().includes("fetch") ||
      error.message?.toLowerCase().includes("timeout");

    if (isNetworkOrTimeout) {
      record.state = "UNCERTAIN";
      options?.onStateChange?.("UNCERTAIN", record);

      // Preserve local draft immediately
      await saveDraftBackup(projectId, doc.circuit, expectedRevision, "network_uncertain");

      // Trigger atomic reconciliation with the SAME opId
      try {
        const reconcileRes: OperationReconcileResponse = await reconcileProjectOperation(
          projectId,
          opId
        );

        if (reconcileRes.status === "COMMITTED" && reconcileRes.revision != null) {
          record.state = "COMMITTED";
          record.resultRevision = reconcileRes.revision;
          options?.onStateChange?.("COMMITTED", record);
          return {
            status: "committed",
            resultRevision: reconcileRes.revision,
            opId,
          };
        } else if (reconcileRes.status === "REJECTED") {
          record.state = "REJECTED";
          record.errorCode = reconcileRes.error_code || "REJECTED_ON_RECONCILE";
          options?.onStateChange?.("REJECTED", record);
          return {
            status: "rejected",
            opId,
            errorCode: reconcileRes.error_code || "REJECTED",
            errorMessage: "Operation was rejected or cancelled during reconciliation.",
          };
        } else {
          // PROCESSING or still indeterminate
          return {
            status: "uncertain",
            opId,
            errorMessage: "Operation status remains indeterminate after reconciliation attempt.",
          };
        }
      } catch (reconcileErr) {
        console.warn("Reconciliation attempt failed:", reconcileErr);
        return {
          status: "uncertain",
          opId,
          errorMessage: "Failed to reach server during reconciliation.",
        };
      }
    }

    // 3. Other unhandled errors
    record.state = "REJECTED";
    record.errorCode = error instanceof Error ? error.message : "UNKNOWN_ERROR";
    options?.onStateChange?.("REJECTED", record);
    throw error;
  } finally {
    activeProjectLocks.delete(projectId);
  }
}

/**
 * Selectively undoes a committed collaborative operation.
 * If another collaborator's changes conflict with the undo (HTTP 409 PRECONDITION_FAILED),
 * returns conflict information cleanly without corrupting local editor state.
 */
export async function executeCollaborativeUndo(
  projectId: string,
  opId: string
): Promise<{ success: boolean; project?: ProjectResponse; conflictMessage?: string }> {
  try {
    const res = await undoProjectOperation(projectId, opId);
    return { success: true, project: res };
  } catch (error) {
    if (error instanceof ApiClientError && error.statusCode === 409) {
      return {
        success: false,
        conflictMessage: error.message || "Cannot undo operation due to subsequent collaborator edits.",
      };
    }
    throw error;
  }
}

/**
 * Redoes a previously undone collaborative operation.
 */
export async function executeCollaborativeRedo(
  projectId: string,
  opId: string
): Promise<{ success: boolean; project?: ProjectResponse; conflictMessage?: string }> {
  try {
    const res = await redoProjectOperation(projectId, opId);
    return { success: true, project: res };
  } catch (error) {
    if (error instanceof ApiClientError && error.statusCode === 409) {
      return {
        success: false,
        conflictMessage: error.message || "Cannot redo operation due to conflicting circuit modifications.",
      };
    }
    throw error;
  }
}

export function getActiveOperation(opId: string): OperationRecord | undefined {
  return activeOperations.get(opId);
}

export function clearActiveOperation(opId: string): void {
  activeOperations.delete(opId);
}
