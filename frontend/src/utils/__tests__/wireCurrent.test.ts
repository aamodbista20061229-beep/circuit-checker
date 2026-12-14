import { describe, expect, it } from "vitest";
import type { CircuitDocument } from "../../types/circuit";
import type { MeasurementSnapshot } from "../../types/measurements";
import { resolveUniqueWireCurrent } from "../wireCurrent";

function createTestCircuit(
  components: CircuitDocument["components"],
  connections: Array<{
    id: string;
    source: CircuitDocument["connections"][0]["source"];
    target: CircuitDocument["connections"][0]["target"];
  }>,
  junctions: CircuitDocument["junctions"] = [],
  mode: "dc" | "ac" | "transient" = "dc",
): CircuitDocument {
  return {
    schema_version: "1.0",
    circuit_id: "c_1",
    metadata: {
      name: "Test Circuit",
    },
    analysis: {
      mode,
      ac_frequency_hz: mode === "ac" ? 1000 : null,
      t_stop_s: null,
      t_step_s: null,
    },
    components,
    connections: connections.map((conn) => ({
      ...conn,
      waypoints: [],
    })),
    junctions,
  };
}

function makeResistor(id: string, designator: string) {
  return {
    id,
    type: "resistor" as const,
    designator,
    parameters: { resistance: 1000 },
    visual: null,
    terminals: [
      { id: `${id}_t0`, name: `${id}_t0`, order: 0 },
      { id: `${id}_t1`, name: `${id}_t1`, order: 1 },
    ],
  };
}

describe("resolveUniqueWireCurrent (Graph-Cut KCL Analysis)", () => {
  const baseMockSnapshot: MeasurementSnapshot = {
    runId: "run_1",
    mode: "dc",
    completedAt: new Date().toISOString(),
    circuitId: "c_1",
    circuitFingerprint: "fp_1",
    connectivity: {
      nodes: {},
      terminal_nodes: {},
      junction_nodes: {},
    },
    nodeVoltages: {},
    branchCurrents: {
      r1: { kind: "scalar", value: 0.01 }, // 10 mA
      r2: { kind: "scalar", value: 0.006 }, // 6 mA
      r3: { kind: "scalar", value: 0.004 }, // 4 mA
      r4: { kind: "scalar", value: 0.005 }, // 5 mA
    },
    componentVoltages: {},
    componentPowers: {},
  };

  it("returns unique current for simple series wire between two terminals (1 terminal on each side)", () => {
    const circuit = createTestCircuit(
      [makeResistor("r1", "R1"), makeResistor("r2", "R2")],
      [
        {
          id: "w_series",
          source: { kind: "terminal", component_id: "r1", terminal_id: "r1_t1" },
          target: { kind: "terminal", component_id: "r2", terminal_id: "r2_t0" },
        },
      ],
    );

    const res = resolveUniqueWireCurrent(circuit, "w_series", baseMockSnapshot);
    expect(res.status).toBe("unique");
    if (res.status === "unique") {
      // r1_t1 is terminal index 1 -> leaves component -> +I_r1 = +0.01 A
      expect(res.value).toEqual({ kind: "scalar", value: 0.01 });
    }
  });

  it("returns unique current when cut isolates 1 terminal on one side and multiple terminals on the other", () => {
    // R1.t1 -> J1. J1 -> R2.t0, J1 -> R3.t0.
    // Wire w1 connects R1.t1 to J1. Removing w1 isolates only R1.t1 on side S_u!
    const circuit = createTestCircuit(
      [makeResistor("r1", "R1"), makeResistor("r2", "R2"), makeResistor("r3", "R3")],
      [
        {
          id: "w1",
          source: { kind: "terminal", component_id: "r1", terminal_id: "r1_t1" },
          target: { kind: "junction", junction_id: "j1" },
        },
        {
          id: "w2",
          source: { kind: "junction", junction_id: "j1" },
          target: { kind: "terminal", component_id: "r2", terminal_id: "r2_t0" },
        },
        {
          id: "w3",
          source: { kind: "junction", junction_id: "j1" },
          target: { kind: "terminal", component_id: "r3", terminal_id: "r3_t0" },
        },
      ],
      [{ id: "j1", position: { x: 100, y: 100 } }],
    );

    const res = resolveUniqueWireCurrent(circuit, "w1", baseMockSnapshot);
    expect(res.status).toBe("unique");
    if (res.status === "unique") {
      expect(res.value).toEqual({ kind: "scalar", value: 0.01 });
    }
  });

  it("returns unique current for bridge wire between two junctions isolating multiple terminals on both sides", () => {
    // S_u has R1.t1 (+0.01) and R2.t1 (+0.006), wire connects J1 to J2
    const circuit = createTestCircuit(
      [makeResistor("r1", "R1"), makeResistor("r2", "R2"), makeResistor("r3", "R3")],
      [
        {
          id: "w_in1",
          source: { kind: "terminal", component_id: "r1", terminal_id: "r1_t1" },
          target: { kind: "junction", junction_id: "j1" },
        },
        {
          id: "w_in2",
          source: { kind: "terminal", component_id: "r2", terminal_id: "r2_t1" },
          target: { kind: "junction", junction_id: "j1" },
        },
        {
          id: "w_trunk",
          source: { kind: "junction", junction_id: "j1" },
          target: { kind: "junction", junction_id: "j2" },
        },
        {
          id: "w_out",
          source: { kind: "junction", junction_id: "j2" },
          target: { kind: "terminal", component_id: "r3", terminal_id: "r3_t0" },
        },
      ],
      [
        { id: "j1", position: { x: 100, y: 100 } },
        { id: "j2", position: { x: 200, y: 100 } },
      ],
    );

    const res = resolveUniqueWireCurrent(circuit, "w_trunk", baseMockSnapshot);
    expect(res.status).toBe("unique");
    if (res.status === "unique") {
      // Sum of R1.t1 (+0.01) + R2.t1 (+0.006) = 0.016 A
      expect(res.value).toEqual({ kind: "scalar", value: 0.016 });
    }
  });

  it("detects parallel loops / cycles of wires and marks current as ambiguous", () => {
    // Triangle of wires between J1, J2, J3
    const circuit = createTestCircuit(
      [],
      [
        {
          id: "w_a",
          source: { kind: "junction", junction_id: "j1" },
          target: { kind: "junction", junction_id: "j2" },
        },
        {
          id: "w_b",
          source: { kind: "junction", junction_id: "j2" },
          target: { kind: "junction", junction_id: "j3" },
        },
        {
          id: "w_c",
          source: { kind: "junction", junction_id: "j3" },
          target: { kind: "junction", junction_id: "j1" },
        },
      ],
      [
        { id: "j1", position: { x: 0, y: 0 } },
        { id: "j2", position: { x: 100, y: 0 } },
        { id: "j3", position: { x: 50, y: 100 } },
      ],
    );

    const res = resolveUniqueWireCurrent(circuit, "w_a", baseMockSnapshot);
    expect(res.status).toBe("ambiguous");
    if (res.status === "ambiguous") {
      expect(res.reason).toContain("loop");
    }
  });

  it("resolves current when one side has Ground but the other side has isolated non-ground terminals", () => {
    const gndComp = {
      id: "gnd1",
      type: "ground" as const,
      designator: "GND1",
      parameters: {},
      visual: null,
      terminals: [{ id: "gnd_t0", name: "gnd_t0", order: 0 }],
    };

    const circuit = createTestCircuit(
      [makeResistor("r1", "R1"), gndComp],
      [
        {
          id: "w_to_gnd",
          source: { kind: "terminal", component_id: "r1", terminal_id: "r1_t1" },
          target: { kind: "terminal", component_id: "gnd1", terminal_id: "gnd_t0" },
        },
      ],
    );

    const res = resolveUniqueWireCurrent(circuit, "w_to_gnd", baseMockSnapshot);
    expect(res.status).toBe("unique");
    if (res.status === "unique") {
      // Source is R1.t1 (+0.01). Ground is on target side (S_v), so S_u cleanly resolves to +0.01 A
      expect(res.value).toEqual({ kind: "scalar", value: 0.01 });
    }
  });

  it("returns 0 A for dead-end wire connected to an open junction", () => {
    const circuit = createTestCircuit(
      [],
      [
        {
          id: "w_dangling",
          source: { kind: "junction", junction_id: "j_dead" },
          target: { kind: "junction", junction_id: "j_main" },
        },
      ],
      [
        { id: "j_dead", position: { x: 0, y: 0 } },
        { id: "j_main", position: { x: 100, y: 0 } },
      ],
    );

    const res = resolveUniqueWireCurrent(circuit, "w_dangling", baseMockSnapshot);
    expect(res.status).toBe("unique");
    if (res.status === "unique") {
      expect(res.value).toEqual({ kind: "scalar", value: 0 });
    }
  });

  it("returns unavailable when snapshot is null", () => {
    const circuit = createTestCircuit([], []);

    const res = resolveUniqueWireCurrent(circuit, "nonexistent", null);
    expect(res.status).toBe("unavailable");
  });

  it("handles AC phasor arithmetic properly", () => {
    const acSnapshot: MeasurementSnapshot = {
      ...baseMockSnapshot,
      mode: "ac",
      branchCurrents: {
        r1: { kind: "phasor", value: { real: 0.03, imag: 0.04 } }, // 30mA + j40mA
      },
    };

    const circuit = createTestCircuit(
      [makeResistor("r1", "R1"), makeResistor("r2", "R2")],
      [
        {
          id: "w_ac",
          source: { kind: "terminal", component_id: "r1", terminal_id: "r1_t1" },
          target: { kind: "terminal", component_id: "r2", terminal_id: "r2_t0" },
        },
      ],
      [],
      "ac",
    );

    const res = resolveUniqueWireCurrent(circuit, "w_ac", acSnapshot);
    expect(res.status).toBe("unique");
    if (res.status === "unique") {
      expect(res.value).toEqual({
        kind: "phasor",
        value: { real: 0.03, imag: 0.04 },
      });
    }
  });
});
