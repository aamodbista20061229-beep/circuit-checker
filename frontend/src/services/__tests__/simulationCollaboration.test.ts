import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CollaborationWsService } from "../collaborationWsService";
import {
  canonicalizeJcs,
  computeCircuitCanonicalJson,
  computeCircuitFingerprint,
} from "../../utils/measurementContract";
import type { CircuitDocument } from "../../types/circuit";

// Load golden fixtures
import dcDividerFixture from "../../test/fixtures/circuit_fingerprints/fixture_dc_divider.json";
import switchedRlcFixture from "../../test/fixtures/circuit_fingerprints/fixture_switched_rlc.json";

// Mock WebSocket
class MockWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];
  url: string;
  readyState: number = 0;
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

describe("Cross-Language Circuit Fingerprinting Parity (Task 16 Phase 3)", () => {
  it("computes exact canonical JSON and SHA-256 for DC Voltage Divider fixture", () => {
    const inputCircuit = dcDividerFixture.input_circuit as unknown as CircuitDocument;
    const canonicalJson = computeCircuitCanonicalJson(inputCircuit);
    expect(canonicalJson).toBe(dcDividerFixture.expected_canonical_json);

    const fingerprint = computeCircuitFingerprint(inputCircuit);
    expect(fingerprint).toBe(dcDividerFixture.expected_sha256);
  });

  it("computes exact canonical JSON and SHA-256 for Switched RLC Transient fixture", () => {
    const inputCircuit = switchedRlcFixture.input_circuit as unknown as CircuitDocument;
    const canonicalJson = computeCircuitCanonicalJson(inputCircuit);
    expect(canonicalJson).toBe(switchedRlcFixture.expected_canonical_json);

    const fingerprint = computeCircuitFingerprint(inputCircuit);
    expect(fingerprint).toBe(switchedRlcFixture.expected_sha256);
  });

  it("guarantees layout and visual metadata independence", () => {
    const circ1 = JSON.parse(JSON.stringify(dcDividerFixture.input_circuit)) as CircuitDocument;
    const circ2 = JSON.parse(JSON.stringify(dcDividerFixture.input_circuit)) as CircuitDocument;

    // Mutate visual properties in circ2
    for (const comp of circ2.components) {
      if (comp.visual) {
        comp.visual.position = { x: 8888, y: -9999 };
        comp.visual.rotation = 270;
        comp.visual.label_visible = false;
      }
      comp.designator = "NEW_DESIG_" + comp.designator;
    }

    const fp1 = computeCircuitFingerprint(circ1);
    const fp2 = computeCircuitFingerprint(circ2);
    expect(fp1).toBe(fp2);
  });

  it("guarantees bidirectional connection endpoint independence", () => {
    const circ1 = JSON.parse(JSON.stringify(dcDividerFixture.input_circuit)) as CircuitDocument;
    const circ2 = JSON.parse(JSON.stringify(dcDividerFixture.input_circuit)) as CircuitDocument;

    // Swap source and target on all connections
    circ2.connections = circ2.connections.map((c) => ({
      ...c,
      source: c.target,
      target: c.source,
    }));

    const canonical1 = computeCircuitCanonicalJson(circ1);
    const canonical2 = computeCircuitCanonicalJson(circ2);
    expect(canonical1).toBe(canonical2);

    const fp1 = computeCircuitFingerprint(circ1);
    const fp2 = computeCircuitFingerprint(circ2);
    expect(fp1).toBe(fp2);
  });

  it("guarantees sensitivity to component parameter changes", () => {
    const circ = JSON.parse(JSON.stringify(dcDividerFixture.input_circuit)) as CircuitDocument;
    const baseFp = computeCircuitFingerprint(circ);

    const r1 = circ.components.find((c) => c.id === "r1");
    if (r1) {
      r1.parameters = { ...r1.parameters, resistance: 9999 };
    }

    const modifiedFp = computeCircuitFingerprint(circ);
    expect(modifiedFp).not.toBe(baseFp);
  });

  it("preserves switch-event temporal sequence order in canonicalization", () => {
    const circ1 = JSON.parse(JSON.stringify(switchedRlcFixture.input_circuit)) as CircuitDocument;
    // Ensure switch has at least 2 distinct temporal events so reversing them changes sequence
    for (const comp of circ1.components) {
      if (comp.type === "switch" && (comp.parameters as any)) {
        (comp.parameters as any).events = [
          { time_s: 0.001, target_state: "closed" },
          { time_s: 0.003, target_state: "open" },
        ];
      }
    }
    const circ2 = JSON.parse(JSON.stringify(circ1)) as CircuitDocument;

    // Reverse events array on switch component
    for (const comp of circ2.components) {
      if (comp.type === "switch" && Array.isArray((comp.parameters as any)?.events)) {
        (comp.parameters as any).events = [...(comp.parameters as any).events].reverse();
      }
    }

    const canonical1 = computeCircuitCanonicalJson(circ1);
    const canonical2 = computeCircuitCanonicalJson(circ2);
    expect(canonical1).not.toBe(canonical2);

    const fp1 = computeCircuitFingerprint(circ1);
    const fp2 = computeCircuitFingerprint(circ2);
    expect(fp1).not.toBe(fp2);
  });

  it("strictly rejects non-finite numbers (NaN, Infinity, -Infinity) per RFC 8785", () => {
    expect(() => canonicalizeJcs(NaN)).toThrow(/Cannot serialize non-finite number/);
    expect(() => canonicalizeJcs(Infinity)).toThrow(/Cannot serialize non-finite number/);
    expect(() => canonicalizeJcs(-Infinity)).toThrow(/Cannot serialize non-finite number/);

    // Within circuit component parameters
    const badCirc = JSON.parse(JSON.stringify(dcDividerFixture.input_circuit)) as CircuitDocument;
    const r1 = badCirc.components.find((c) => c.id === "r1");
    if (r1) {
      r1.parameters = { ...r1.parameters, resistance: NaN };
    }

    expect(() => computeCircuitCanonicalJson(badCirc)).toThrow(/Cannot serialize non-finite number/);
  });

  it("strictly enforces ECMA-262 / RFC 8785 numeric serialization boundaries", () => {
    expect(canonicalizeJcs(1e20)).toBe("100000000000000000000");
    expect(canonicalizeJcs(1e21)).toBe("1e+21");
    expect(canonicalizeJcs(1e-6)).toBe("0.000001");
    expect(canonicalizeJcs(1e-7)).toBe("1e-7");
    expect(canonicalizeJcs(-0.0)).toBe("0");

    // Negative boundaries
    expect(canonicalizeJcs(-1e20)).toBe("-100000000000000000000");
    expect(canonicalizeJcs(-1e21)).toBe("-1e+21");
    expect(canonicalizeJcs(-1e-6)).toBe("-0.000001");
    expect(canonicalizeJcs(-1e-7)).toBe("-1e-7");
  });
});

describe("Collaboration WebSocket Simulation Lifecycle Events (Task 16 Phase 3)", () => {
  let originalWebSocket: typeof WebSocket;

  beforeEach(() => {
    MockWebSocket.instances = [];
    originalWebSocket = globalThis.WebSocket;
    (globalThis as unknown as { WebSocket: typeof MockWebSocket }).WebSocket = MockWebSocket;
    vi.useFakeTimers();
  });

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("dispatches simulation_started, simulation_completed, and simulation_failed events", async () => {
    const service = new CollaborationWsService();
    const startedEvents: any[] = [];
    const completedEvents: any[] = [];
    const failedEvents: any[] = [];
    const snapshotEvents: any[] = [];

    service.setCallbacks({
      onSimulationStarted: (ev) => startedEvents.push(ev),
      onSimulationCompleted: (ev) => completedEvents.push(ev),
      onSimulationFailed: (ev) => failedEvents.push(ev),
      onRoomSnapshot: (snap) => snapshotEvents.push(snap),
    });

    // Directly test message handler
    const mockWs = new MockWebSocket("ws://localhost/test");
    (service as any).ws = mockWs;
    mockWs.readyState = MockWebSocket.OPEN;

    // 1. Room snapshot with latest simulation
    (service as any).handleMessage({
      type: "room_snapshot",
      project_id: "p1",
      current_revision: 3,
      active_clients: [],
      latest_simulation: {
        run_id: "run_prev",
        circuit_revision: 2,
        mode: "dc",
        status: "completed",
        completed_at: "2026-12-13T10:00:00Z",
      },
      server_time: "2026-12-13T10:00:01Z",
    });

    expect(snapshotEvents).toHaveLength(1);
    expect(snapshotEvents[0].currentRevision).toBe(3);
    expect(snapshotEvents[0].latestSimulation?.runId).toBe("run_prev");

    // 2. Simulation started
    (service as any).handleMessage({
      type: "simulation_started",
      project_id: "p1",
      circuit_revision: 3,
      fingerprint: "fp_abc",
      mode: "dc",
      started_at: "2026-12-13T10:01:00Z",
      started_by: { role: "editor" },
    });

    expect(startedEvents).toHaveLength(1);
    expect(startedEvents[0].circuitRevision).toBe(3);
    expect(startedEvents[0].fingerprint).toBe("fp_abc");

    // 3. Simulation completed
    (service as any).handleMessage({
      type: "simulation_completed",
      project_id: "p1",
      run_id: "run_new",
      circuit_revision: 3,
      fingerprint: "fp_abc",
      mode: "dc",
      completed_at: "2026-12-13T10:01:05Z",
      summary: { node_count: 3 },
    });

    expect(completedEvents).toHaveLength(1);
    expect(completedEvents[0].runId).toBe("run_new");
    expect(completedEvents[0].summary.node_count).toBe(3);

    // 4. Simulation failed
    (service as any).handleMessage({
      type: "simulation_failed",
      project_id: "p1",
      run_id: "run_fail",
      circuit_revision: 3,
      fingerprint: "fp_abc",
      mode: "dc",
      error: { code: "SINGULAR_CIRCUIT", message: "Matrix singular" },
      failed_at: "2026-12-13T10:01:10Z",
    });

    expect(failedEvents).toHaveLength(1);
    expect(failedEvents[0].error.code).toBe("SINGULAR_CIRCUIT");
  });

  it("handles revision_update events and dispatches to onRevisionGap", () => {
    const service = new CollaborationWsService();
    const revisionGaps: number[] = [];

    service.setCallbacks({
      onRevisionGap: (rev) => revisionGaps.push(rev),
    });

    const mockWs = new MockWebSocket("ws://localhost/test");
    (service as any).ws = mockWs;
    mockWs.readyState = MockWebSocket.OPEN;

    (service as any).handleMessage({
      type: "revision_update",
      project_id: "p1",
      current_revision: 5,
      op_id: "op_123",
    });

    expect(revisionGaps).toEqual([5]);
  });
});

