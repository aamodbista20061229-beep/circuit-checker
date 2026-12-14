import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  getClientId,
  generateOpId,
  submitProjectOperation,
  executeCollaborativeUndo,
  executeCollaborativeRedo,
} from "../operationLifecycle";
import * as projectsApi from "../../api/projectsApi";
import * as localDraftStorage from "../../utils/localDraftStorage";
import { ApiClientError } from "../../api/client";
import { createEmptyCircuitDocument } from "../../utils/circuitAdapter";
import type { ProjectDocument } from "../../types/project";

describe("operationLifecycle", () => {
  let sampleDoc: ProjectDocument;

  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();

    sampleDoc = {
      schema_version: "1.0",
      project: {
        id: "proj_test_123",
        name: "Test Lifecycle Project",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      circuit: {
        ...createEmptyCircuitDocument(),
        components: [
          {
            id: "r1",
            type: "resistor",
            designator: "R1",
            parameters: { resistance: 1000 },
            terminals: [],
            visual: { position: { x: 100, y: 100 }, rotation: 0, label_visible: true },
          },
        ],
      },
      presentation: { groups: [] },
    };

    vi.spyOn(localDraftStorage, "saveDraftBackup").mockResolvedValue(undefined);
  });

  describe("client and op IDs", () => {
    it("generates and persists a stable client identifier in sessionStorage", () => {
      const cid1 = getClientId();
      expect(cid1).toBeTruthy();
      const cid2 = getClientId();
      expect(cid2).toBe(cid1);
    });

    it("generates unique op UUIDs", () => {
      const op1 = generateOpId();
      const op2 = generateOpId();
      expect(op1).toBeTruthy();
      expect(op2).toBeTruthy();
      expect(op1).not.toBe(op2);
    });
  });

  describe("submitProjectOperation", () => {
    it("executes successful mutation and transitions PENDING -> COMMITTED", async () => {
      const stateTransitions: string[] = [];

      vi.spyOn(projectsApi, "updateProject").mockResolvedValue({
        id: "proj_test_123",
        workspace_id: "ws_1",
        name: "Test Lifecycle Project",
        description: null,
        current_revision: 2,
        circuit: sampleDoc.circuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:01:00.000Z",
      });

      const res = await submitProjectOperation("proj_test_123", sampleDoc, 1, {
        onStateChange: (state) => stateTransitions.push(state),
      });

      expect(res.status).toBe("committed");
      expect(res.resultRevision).toBe(2);
      expect(stateTransitions).toEqual(["PENDING", "COMMITTED"]);
    });

    it("prevents duplicate concurrent submissions for the same project", async () => {
      let resolveFirst: (val: any) => void;
      const firstPromise = new Promise((resolve) => {
        resolveFirst = resolve;
      });

      vi.spyOn(projectsApi, "updateProject").mockImplementation(() => firstPromise as any);

      // Start first operation (takes lock)
      const op1Promise = submitProjectOperation("proj_test_123", sampleDoc, 1);

      // Attempt second operation concurrently while first is in-flight
      const op2Res = await submitProjectOperation("proj_test_123", sampleDoc, 1);

      expect(op2Res.status).toBe("rejected");
      expect(op2Res.errorCode).toBe("CONCURRENT_MUTATION_IN_FLIGHT");

      // Complete first
      resolveFirst!({
        id: "proj_test_123",
        workspace_id: "ws_1",
        name: "Test Lifecycle Project",
        current_revision: 2,
        circuit_json: JSON.stringify(sampleDoc.circuit),
        circuit_hash: "hash_rev_2",
        updated_at: "2026-01-01T00:01:00.000Z",
      });

      const op1Res = await op1Promise;
      expect(op1Res.status).toBe("committed");
    });

    it("handles 409 revision conflict: transitions to REJECTED and backs up draft", async () => {
      const stateTransitions: string[] = [];
      const conflictError = new ApiClientError({
        message: "Revision conflict detected",
        statusCode: 409,
        code: "REVISION_CONFLICT",
      });

      vi.spyOn(projectsApi, "updateProject").mockRejectedValue(conflictError);

      const res = await submitProjectOperation("proj_test_123", sampleDoc, 1, {
        onStateChange: (state) => stateTransitions.push(state),
      });

      expect(res.status).toBe("conflict");
      expect(res.errorCode).toBe("REVISION_CONFLICT");
      expect(stateTransitions).toEqual(["PENDING", "REJECTED"]);
      expect(localDraftStorage.saveDraftBackup).toHaveBeenCalledWith(
        "proj_test_123",
        sampleDoc.circuit,
        1,
        "revision_conflict"
      );
    });

    it("handles network timeout: enters UNCERTAIN, backs up draft, and reconciles COMMITTED", async () => {
      const stateTransitions: string[] = [];
      const networkError = new Error("Failed to fetch: NetworkError when attempting to fetch resource");

      vi.spyOn(projectsApi, "updateProject").mockRejectedValue(networkError);
      vi.spyOn(projectsApi, "reconcileProjectOperation").mockResolvedValue({
        status: "COMMITTED",
        revision: 2,
      });

      const res = await submitProjectOperation("proj_test_123", sampleDoc, 1, {
        opId: "test_reconcile_op",
        onStateChange: (state) => stateTransitions.push(state),
      });

      expect(res.status).toBe("committed");
      expect(res.resultRevision).toBe(2);
      expect(stateTransitions).toEqual(["PENDING", "UNCERTAIN", "COMMITTED"]);
      expect(localDraftStorage.saveDraftBackup).toHaveBeenCalledWith(
        "proj_test_123",
        sampleDoc.circuit,
        1,
        "network_uncertain"
      );
      expect(projectsApi.reconcileProjectOperation).toHaveBeenCalledWith(
        "proj_test_123",
        "test_reconcile_op"
      );
    });

    it("handles network timeout: enters UNCERTAIN and reconciles REJECTED", async () => {
      const stateTransitions: string[] = [];
      const networkError = new Error("Failed to fetch");

      vi.spyOn(projectsApi, "updateProject").mockRejectedValue(networkError);
      vi.spyOn(projectsApi, "reconcileProjectOperation").mockResolvedValue({
        status: "REJECTED",
        error_code: "CLIENT_TOMBSTONE",
      });

      const res = await submitProjectOperation("proj_test_123", sampleDoc, 1, {
        opId: "test_reconcile_op_tombstone",
        onStateChange: (state) => stateTransitions.push(state),
      });

      expect(res.status).toBe("rejected");
      expect(res.errorCode).toBe("CLIENT_TOMBSTONE");
      expect(stateTransitions).toEqual(["PENDING", "UNCERTAIN", "REJECTED"]);
    });
  });

  describe("executeCollaborativeUndo and executeCollaborativeRedo", () => {
    it("executeCollaborativeUndo returns success on committed undo", async () => {
      vi.spyOn(projectsApi, "undoProjectOperation").mockResolvedValue({
        id: "proj_test_123",
        workspace_id: "ws_1",
        name: "Test Lifecycle Project",
        description: null,
        current_revision: 3,
        circuit: sampleDoc.circuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:02:00.000Z",
      });

      const res = await executeCollaborativeUndo("proj_test_123", "op_to_undo");
      expect(res.success).toBe(true);
      expect(res.project?.current_revision).toBe(3);
    });

    it("executeCollaborativeUndo catches 409 precondition conflict gracefully without throwing", async () => {
      const conflictErr = new ApiClientError({
        message: "Conflict: cannot remove component with incident wires",
        statusCode: 409,
      });
      vi.spyOn(projectsApi, "undoProjectOperation").mockRejectedValue(conflictErr);

      const res = await executeCollaborativeUndo("proj_test_123", "op_to_undo");
      expect(res.success).toBe(false);
      expect(res.conflictMessage).toContain("cannot remove component");
    });

    it("executeCollaborativeRedo returns success on committed redo", async () => {
      vi.spyOn(projectsApi, "redoProjectOperation").mockResolvedValue({
        id: "proj_test_123",
        workspace_id: "ws_1",
        name: "Test Lifecycle Project",
        description: null,
        current_revision: 4,
        circuit: sampleDoc.circuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:03:00.000Z",
      });

      const res = await executeCollaborativeRedo("proj_test_123", "op_to_redo");
      expect(res.success).toBe(true);
      expect(res.project?.current_revision).toBe(4);
    });

    it("executeCollaborativeRedo catches 409 conflict gracefully without throwing", async () => {
      const conflictErr = new ApiClientError({
        message: "Conflict: component already exists",
        statusCode: 409,
      });
      vi.spyOn(projectsApi, "redoProjectOperation").mockRejectedValue(conflictErr);

      const res = await executeCollaborativeRedo("proj_test_123", "op_to_redo");
      expect(res.success).toBe(false);
      expect(res.conflictMessage).toContain("component already exists");
    });
  });
});
