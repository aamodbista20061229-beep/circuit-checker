import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useCollaboration } from "../useCollaboration";
import * as simulationApi from "../../api/simulationApi";
import * as projectsApi from "../../api/projectsApi";
import type { CircuitDocument } from "../../types/circuit";
import type { ProjectDocument } from "../../types/project";
import type { SimulationResponse } from "../../api/types";
import { computeCircuitFingerprint } from "../../utils/measurementContract";

// Simple test circuit
const testCircuit: CircuitDocument = {
  circuit_id: "test_circ",
  schema_version: "1.0",
  metadata: { name: "Test Circuit" },
  components: [
    {
      id: "r1",
      designator: "R1",
      type: "resistor",
      parameters: { resistance: 1000 },
      terminals: [
        { id: "t1", name: "1", order: 0 },
        { id: "t2", name: "2", order: 1 },
      ],
      visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true },
    },
  ],
  connections: [],
  junctions: [],
  analysis: {
    mode: "dc",
    ac_frequency_hz: null,
    t_stop_s: null,
    t_step_s: null,
  },
};

const testProjectDoc: ProjectDocument = {
  schema_version: "1.0",
  project: {
    id: "proj_1",
    name: "Test Project",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    description: null,
  },
  circuit: testCircuit,
  presentation: { groups: [] },
  sync: {
    backendProjectId: "proj_1",
    workspaceId: "ws_1",
    backendRevision: 2,
    hasUnsyncedWork: false,
    lastSyncedAt: "2026-01-01T00:00:00Z",
  },
};

// Mock WebSocket class
class MockWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];
  url: string;
  readyState: number = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sentData: string[] = [];

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sentData.push(data);
  }

  close() {
    this.readyState = 3;
    if (this.onclose) this.onclose();
  }

  simulateOpen() {
    this.readyState = 1;
    if (this.onopen) this.onopen();
  }

  simulateMessage(msg: Record<string, unknown>) {
    if (this.onmessage) {
      this.onmessage({ data: JSON.stringify(msg) });
    }
  }

  simulateClose() {
    this.readyState = 3;
    if (this.onclose) this.onclose();
  }
}

describe("useCollaboration Hook Integration", () => {
  let originalWebSocket: typeof WebSocket;

  beforeEach(() => {
    MockWebSocket.instances = [];
    originalWebSocket = globalThis.WebSocket;
    (globalThis as unknown as { WebSocket: typeof MockWebSocket }).WebSocket = MockWebSocket;
    (window as unknown as { WebSocket: typeof MockWebSocket }).WebSocket = MockWebSocket;

    vi.spyOn(projectsApi, "createWsTicket").mockResolvedValue({
      ticket: "test_ticket",
      expires_in: 30,
    });
  });

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket;
    (window as unknown as { WebSocket: typeof WebSocket }).WebSocket = originalWebSocket;
    vi.restoreAllMocks();
  });

  it("connects when projectId is provided and disconnects on unmount", async () => {
    const onApplyRemoteSimulation = vi.fn();
    const onApplyRemoteSimulationFailure = vi.fn();
    const onRevisionGap = vi.fn();

    const { result, unmount } = renderHook(() =>
      useCollaboration({
        projectId: "proj_1",
        currentProjectDoc: testProjectDoc,
        circuit: testCircuit,
        isSimulating: false,
        lastRunTimestamp: null,
        onApplyRemoteSimulation,
        onApplyRemoteSimulationFailure,
        onRevisionGap,
      })
    );

    // Initial state
    expect(result.current.connectionStatus).toBe("connecting");

    // Allow promise tick for createWsTicket to resolve and construct MockWebSocket
    await act(async () => {
      await Promise.resolve();
    });

    // Simulate WebSocket open and initial snapshot
    await act(async () => {
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        project_id: "proj_1",
        current_revision: 2,
        active_clients: [
          {
            client_instance_id: "client_2",
            session_id: "sess_2",
            user_name: "Collaborator Bob",
            role: "editor",
            cursor: { x: 50, y: 100 },
            selected_ids: ["r1"],
          },
        ],
        latest_simulation: null,
        server_time: new Date().toISOString(),
      });
    });

    expect(result.current.connectionStatus).toBe("connected");
    expect(result.current.collaborators).toHaveLength(1);
    expect(result.current.collaborators[0].userName).toBe("Collaborator Bob");

    // Unmount
    const ws = MockWebSocket.instances[0];
    unmount();
    expect(ws.readyState).toBe(MockWebSocket.CLOSED);
  });

  it("fetches exact run by runId on simulation_completed and validates revision & fingerprint", async () => {
    const fingerprint = computeCircuitFingerprint(testCircuit);
    const mockRun: SimulationResponse = {
      run_id: "exact_run_456",
      project_id: "proj_1",
      revision: 2,
      mode: "dc",
      status: "completed",
      result: { node_voltages: { n1: 5.0 } },
      error: null,
      verification: null,
      created_at: "2026-12-13T12:00:00Z",
    };

    const getRunSpy = vi
      .spyOn(simulationApi, "getProjectSimulationRun")
      .mockResolvedValue(mockRun);
    const getLatestSpy = vi.spyOn(simulationApi, "getLatestProjectSimulationRun");

    const onApplyRemoteSimulation = vi.fn().mockReturnValue(true);
    const onApplyRemoteSimulationFailure = vi.fn();
    const onRevisionGap = vi.fn();

    renderHook(() =>
      useCollaboration({
        projectId: "proj_1",
        currentProjectDoc: testProjectDoc,
        circuit: testCircuit,
        isSimulating: false,
        lastRunTimestamp: 1000,
        onApplyRemoteSimulation,
        onApplyRemoteSimulationFailure,
        onRevisionGap,
      })
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();
      ws.simulateMessage({
        type: "simulation_completed",
        project_id: "proj_1",
        run_id: "exact_run_456",
        circuit_revision: 2,
        fingerprint,
        mode: "dc",
        completed_at: "2026-12-13T12:00:00Z",
      });
    });

    // Assert exact run was fetched, not latest
    expect(getRunSpy).toHaveBeenCalledWith("proj_1", "exact_run_456", expect.any(AbortSignal));
    expect(getLatestSpy).not.toHaveBeenCalled();

    // Assert result was applied
    expect(onApplyRemoteSimulation).toHaveBeenCalledWith(mockRun, testCircuit);
  });

  it("ignores simulation_completed when local simulation is actively running", async () => {
    const getRunSpy = vi.spyOn(simulationApi, "getProjectSimulationRun");
    const onApplyRemoteSimulation = vi.fn();

    renderHook(() =>
      useCollaboration({
        projectId: "proj_1",
        currentProjectDoc: testProjectDoc,
        circuit: testCircuit,
        isSimulating: true, // Local simulation in flight
        lastRunTimestamp: null,
        onApplyRemoteSimulation,
        onApplyRemoteSimulationFailure: vi.fn(),
        onRevisionGap: vi.fn(),
      })
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();
      ws.simulateMessage({
        type: "simulation_completed",
        project_id: "proj_1",
        run_id: "exact_run_456",
        circuit_revision: 2,
        fingerprint: computeCircuitFingerprint(testCircuit),
        mode: "dc",
        completed_at: "2026-12-13T12:00:00Z",
      });
    });

    expect(getRunSpy).not.toHaveBeenCalled();
    expect(onApplyRemoteSimulation).not.toHaveBeenCalled();
  });

  it("dispatches simulation_failed to onApplyRemoteSimulationFailure", async () => {
    const onApplyRemoteSimulationFailure = vi.fn();

    renderHook(() =>
      useCollaboration({
        projectId: "proj_1",
        currentProjectDoc: testProjectDoc,
        circuit: testCircuit,
        isSimulating: false,
        lastRunTimestamp: null,
        onApplyRemoteSimulation: vi.fn(),
        onApplyRemoteSimulationFailure,
        onRevisionGap: vi.fn(),
      })
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();
      ws.simulateMessage({
        type: "simulation_failed",
        project_id: "proj_1",
        run_id: "run_err",
        circuit_revision: 2,
        fingerprint: computeCircuitFingerprint(testCircuit),
        mode: "dc",
        error: { code: "SINGULAR_CIRCUIT", message: "Circuit matrix singular" },
        failed_at: "2026-12-13T12:00:00Z",
      });
    });

    expect(onApplyRemoteSimulationFailure).toHaveBeenCalledWith({
      code: "SINGULAR_CIRCUIT",
      message: "Circuit matrix singular",
    });
  });

  it("dispatches revision_update to onRevisionGap", async () => {
    const onRevisionGap = vi.fn();

    renderHook(() =>
      useCollaboration({
        projectId: "proj_1",
        currentProjectDoc: testProjectDoc,
        circuit: testCircuit,
        isSimulating: false,
        lastRunTimestamp: null,
        onApplyRemoteSimulation: vi.fn(),
        onApplyRemoteSimulationFailure: vi.fn(),
        onRevisionGap,
      })
    );

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();
      ws.simulateMessage({
        type: "revision_update",
        project_id: "proj_1",
        current_revision: 5,
        op_id: "op_abc",
      });
    });

    expect(onRevisionGap).toHaveBeenCalledWith(5);
  });
});
