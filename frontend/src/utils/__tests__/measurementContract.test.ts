import { describe, expect, it } from "vitest";

import type { CircuitDocument, CapacitorParams } from "../../types/circuit";
import type {
  ConnectivityMap,
  RawSimulationResponse,
} from "../../types/measurements";
import {
  computeCircuitFingerprint,
  getComponentCurrent,
  getComponentPower,
  getComponentVoltage,
  getEndpointNode,
  getJunctionNode,
  getNodeVoltage,
  getTerminalNode,
  isMeasurementSnapshotCurrent,
  parseMeasurementSnapshot,
} from "../measurementContract";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function twoTerminals(id: string) {
  return [
    { id: `${id}_1`, name: "1", order: 0 },
    { id: `${id}_2`, name: "2", order: 1 },
  ];
}

function makeCircuit(): CircuitDocument {
  return {
    schema_version: "1.0",
    circuit_id: "c1",
    metadata: { name: "Contract" },
    analysis: {
      mode: "dc",
      ac_frequency_hz: null,
      t_stop_s: null,
      t_step_s: null,
    },
    components: [
      {
        id: "V1",
        designator: "V1",
        type: "dc_voltage_source",
        parameters: { voltage: 10 },
        terminals: twoTerminals("V1"),
        visual: null,
      },
      {
        id: "R1",
        designator: "R1",
        type: "resistor",
        parameters: { resistance: 1000 },
        terminals: twoTerminals("R1"),
        visual: null,
      },
      {
        id: "GND1",
        designator: "GND1",
        type: "ground",
        parameters: {},
        terminals: [{ id: "g", name: "gnd", order: 0 }],
        visual: null,
      },
    ],
    connections: [
      {
        id: "w1",
        source: { kind: "terminal", component_id: "V1", terminal_id: "V1_1" },
        target: { kind: "terminal", component_id: "R1", terminal_id: "R1_1" },
        waypoints: [],
      },
      {
        id: "w2",
        source: { kind: "terminal", component_id: "R1", terminal_id: "R1_2" },
        target: { kind: "junction", junction_id: "j0" },
        waypoints: [],
      },
      {
        id: "w3",
        source: { kind: "terminal", component_id: "V1", terminal_id: "V1_2" },
        target: { kind: "junction", junction_id: "j0" },
        waypoints: [],
      },
      {
        id: "w4",
        source: { kind: "terminal", component_id: "GND1", terminal_id: "g" },
        target: { kind: "junction", junction_id: "j0" },
        waypoints: [],
      },
    ],
    junctions: [{ id: "j0", position: null }],
  };
}

function makeConnectivity(): ConnectivityMap {
  return {
    nodes: {
      n0: {
        id: "n0",
        is_ground: true,
        anchor: "terminal:GND1:g",
        terminals: [
          { component_id: "GND1", terminal_id: "g" },
          { component_id: "R1", terminal_id: "R1_2" },
          { component_id: "V1", terminal_id: "V1_2" },
        ],
        junction_ids: ["j0"],
      },
      n1: {
        id: "n1",
        is_ground: false,
        anchor: "terminal:R1:R1_1",
        terminals: [
          { component_id: "R1", terminal_id: "R1_1" },
          { component_id: "V1", terminal_id: "V1_1" },
        ],
        junction_ids: [],
      },
    },
    terminal_nodes: {
      V1: { V1_1: "n1", V1_2: "n0" },
      R1: { R1_1: "n1", R1_2: "n0" },
      GND1: { g: "n0" },
    },
    junction_nodes: { j0: "n0" },
  };
}

function makeDcResponse(): RawSimulationResponse {
  return {
    run_id: "run-1",
    mode: "dc",
    status: "completed",
    created_at: "2026-01-01T00:00:00Z",
    result: {
      circuit_id: "c1",
      node_voltages: { n0: 0, n1: 10 },
      branch_currents: { R1: 0.01, V1: -0.01 },
      component_voltages: { R1: 10, V1: -10 },
      component_powers: { R1: 0.1, V1: -0.1 },
      connectivity: makeConnectivity(),
    },
  };
}

function makeFingerprintCircuit(params: CapacitorParams): CircuitDocument {
  return {
    schema_version: "1.0",
    circuit_id: "fingerprint",
    metadata: { name: "Fingerprint" },
    analysis: {
      mode: "dc",
      ac_frequency_hz: null,
      t_stop_s: null,
      t_step_s: null,
    },
    components: [
      {
        id: "C1",
        designator: "C1",
        type: "capacitor",
        parameters: params,
        terminals: twoTerminals("C1"),
        visual: null,
      },
    ],
    connections: [],
    junctions: [],
  };
}

describe("measurement contract parser", () => {
  it("parses a completed DC response and resolves terminals and junctions", () => {
    const snapshot = parseMeasurementSnapshot(makeCircuit(), makeDcResponse());

    expect(snapshot).not.toBeNull();
    if (!snapshot) return;

    expect(snapshot.runId).toBe("run-1");
    expect(snapshot.mode).toBe("dc");
    expect(snapshot.circuitId).toBe("c1");
    expect(snapshot.completedAt).toBe("2026-01-01T00:00:00Z");

    expect(getTerminalNode(snapshot.connectivity, "V1", "V1_1")).toBe("n1");
    expect(getTerminalNode(snapshot.connectivity, "missing", "x")).toBeNull();
    expect(getJunctionNode(snapshot.connectivity, "j0")).toBe("n0");
    expect(getJunctionNode(snapshot.connectivity, "missing")).toBeNull();
    expect(
      getEndpointNode(snapshot.connectivity, {
        kind: "terminal",
        component_id: "R1",
        terminal_id: "R1_2",
      }),
    ).toBe("n0");
    expect(
      getEndpointNode(snapshot.connectivity, {
        kind: "junction",
        junction_id: "j0",
      }),
    ).toBe("n0");

    expect(getNodeVoltage(snapshot, "n1")).toEqual({
      kind: "scalar",
      value: 10,
    });
    expect(getComponentVoltage(snapshot, "R1")).toEqual({
      kind: "scalar",
      value: 10,
    });
    expect(getComponentCurrent(snapshot, "R1")).toEqual({
      kind: "scalar",
      value: 0.01,
    });
    expect(getComponentPower(snapshot, "R1")).toEqual({
      kind: "scalar",
      value: 0.1,
    });
    expect(getComponentCurrent(snapshot, "missing")).toBeNull();
  });

  it("parses AC phasors and complex power", () => {
    const response = makeDcResponse();
    response.mode = "ac";
    response.result = {
      circuit_id: "c1",
      frequency_hz: 1000,
      omega_rad_s: 6283.185,
      node_voltages: {
        n0: { real: 0, imag: 0 },
        n1: { real: 10, imag: 0 },
      },
      branch_currents: {
        R1: { real: 0.01, imag: 0 },
        V1: { real: -0.01, imag: 0 },
      },
      component_voltages: {
        R1: { real: 10, imag: 0 },
        V1: { real: -10, imag: 0 },
      },
      complex_powers: {
        R1: { real: 0.1, imag: 0 },
        V1: { real: -0.1, imag: 0 },
      },
      connectivity: makeConnectivity(),
    };

    const snapshot = parseMeasurementSnapshot(makeCircuit(), response);
    expect(snapshot).not.toBeNull();
    if (!snapshot) return;

    expect(getNodeVoltage(snapshot, "n1")).toEqual({
      kind: "phasor",
      value: { real: 10, imag: 0 },
    });
    expect(getComponentPower(snapshot, "R1")).toEqual({
      kind: "phasor",
      value: { real: 0.1, imag: 0 },
    });
  });

  it("parses transient waveforms with their timestamps", () => {
    const response = makeDcResponse();
    response.mode = "transient";
    response.result = {
      circuit_id: "c1",
      t_stop_s: 0.002,
      t_step_s: 0.001,
      time_points: [0, 0.001, 0.002],
      node_voltages: { n0: [0, 0, 0], n1: [0, 5, 10] },
      branch_currents: {
        R1: [0, 0.005, 0.01],
        V1: [0, -0.005, -0.01],
      },
      component_voltages: { R1: [0, 5, 10], V1: [0, -5, -10] },
      component_powers: { R1: [0, 0.025, 0.1], V1: [0, 0.025, 0.1] },
      connectivity: makeConnectivity(),
    };

    const snapshot = parseMeasurementSnapshot(makeCircuit(), response);
    expect(snapshot).not.toBeNull();
    if (!snapshot) return;

    expect(getNodeVoltage(snapshot, "n1")).toEqual({
      kind: "waveform",
      timePoints: [0, 0.001, 0.002],
      values: [0, 5, 10],
    });
  });

  it("rejects failed, incomplete, mismatched, and malformed responses", () => {
    const circuit = makeCircuit();

    const failed = makeDcResponse();
    failed.status = "failed";
    expect(parseMeasurementSnapshot(circuit, failed)).toBeNull();

    const missingResult = makeDcResponse();
    missingResult.result = null;
    expect(parseMeasurementSnapshot(circuit, missingResult)).toBeNull();

    const missingRunId = makeDcResponse();
    missingRunId.run_id = "";
    expect(parseMeasurementSnapshot(circuit, missingRunId)).toBeNull();

    const mismatch = makeDcResponse();
    (mismatch.result as Record<string, unknown>).circuit_id = "other";
    expect(parseMeasurementSnapshot(circuit, mismatch)).toBeNull();

    const missingConnectivity = makeDcResponse();
    delete (missingConnectivity.result as Record<string, unknown>).connectivity;
    expect(parseMeasurementSnapshot(circuit, missingConnectivity)).toBeNull();

    const incomplete = makeDcResponse();
    const connectivity = (incomplete.result as Record<string, unknown>)
      .connectivity as ConnectivityMap;
    delete connectivity.terminal_nodes.V1.V1_2;
    expect(parseMeasurementSnapshot(circuit, incomplete)).toBeNull();

    const extraNodeVoltage = makeDcResponse();
    (
      (extraNodeVoltage.result as Record<string, unknown>)
        .node_voltages as Record<string, number>
    ).n2 = 5;
    expect(parseMeasurementSnapshot(circuit, extraNodeVoltage)).toBeNull();

    const malformedAc = makeDcResponse();
    malformedAc.mode = "ac";
    malformedAc.result = {
      circuit_id: "c1",
      node_voltages: { n0: 0, n1: 10 },
      branch_currents: {},
      component_voltages: {},
      complex_powers: {},
      connectivity: makeConnectivity(),
    };
    expect(parseMeasurementSnapshot(circuit, malformedAc)).toBeNull();
  });
});

describe("circuit fingerprint and staleness", () => {
  it("is deterministic under object key ordering", () => {
    const first = makeFingerprintCircuit({
      capacitance: 1e-6,
      initial_voltage: 0,
    });
    const second = makeFingerprintCircuit({
      initial_voltage: 0,
      capacitance: 1e-6,
    });

    expect(computeCircuitFingerprint(first)).toBe(
      computeCircuitFingerprint(second),
    );
  });

  it("ignores visual-only changes", () => {
    const base = makeCircuit();
    const visual = clone(base);
    visual.metadata.name = "Renamed";
    visual.components[0].designator = "VX";
    visual.components[0].visual = {
      position: { x: 10, y: 20 },
      rotation: 90,
      label_visible: false,
    };
    visual.components[0].terminals[0].name = "renamed terminal";
    visual.connections[0].waypoints = [{ x: 5, y: 6 }];
    visual.junctions[0].position = { x: 30, y: 40 };

    expect(computeCircuitFingerprint(visual)).toBe(
      computeCircuitFingerprint(base),
    );
  });

  it("changes for parameters, connections, junctions, and analysis", () => {
    const base = makeCircuit();
    const baseFingerprint = computeCircuitFingerprint(base);

    const parameter = clone(base);
    const resistor = parameter.components.find(
      (component) => component.id === "R1",
    );
    if (resistor?.type === "resistor") resistor.parameters.resistance = 2000;
    expect(computeCircuitFingerprint(parameter)).not.toBe(baseFingerprint);

    const connection = clone(base);
    connection.connections[0].target = {
      kind: "terminal",
      component_id: "R1",
      terminal_id: "R1_2",
    };
    expect(computeCircuitFingerprint(connection)).not.toBe(baseFingerprint);

    const junction = clone(base);
    junction.junctions.push({ id: "j1", position: null });
    expect(computeCircuitFingerprint(junction)).not.toBe(baseFingerprint);

    const analysis = clone(base);
    analysis.analysis.mode = "ac";
    expect(computeCircuitFingerprint(analysis)).not.toBe(baseFingerprint);
  });

  it("detects stale snapshots without rejecting visual edits", () => {
    const circuit = makeCircuit();
    const snapshot = parseMeasurementSnapshot(circuit, makeDcResponse());
    expect(snapshot).not.toBeNull();
    if (!snapshot) return;

    expect(isMeasurementSnapshotCurrent(snapshot, circuit)).toBe(true);

    const visual = clone(circuit);
    visual.components[0].visual = {
      position: { x: 1, y: 2 },
      rotation: 0,
      label_visible: true,
    };
    expect(isMeasurementSnapshotCurrent(snapshot, visual)).toBe(true);

    const electrical = clone(circuit);
    const resistor = electrical.components.find(
      (component) => component.id === "R1",
    );
    if (resistor?.type === "resistor") resistor.parameters.resistance = 5;
    expect(isMeasurementSnapshotCurrent(snapshot, electrical)).toBe(false);

    const otherCircuit = clone(circuit);
    otherCircuit.circuit_id = "other";
    expect(isMeasurementSnapshotCurrent(snapshot, otherCircuit)).toBe(false);
  });
});
