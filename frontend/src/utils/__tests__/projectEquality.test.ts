import { describe, it, expect } from "vitest";
import {
  isCircuitAndPresentationEqual,
  areComponentsEqual,
} from "../projectEquality";
import type { CircuitDocument, CircuitComponent } from "../../types/circuit";
import type { CircuitGroup } from "../../types/project";

const baseCircuit: CircuitDocument = {
  circuit_id: "circ_1",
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
      visual: { position: { x: 100, y: 100 }, rotation: 0, label_visible: true },
    },
  ],
  connections: [
    {
      id: "w1",
      source: { kind: "terminal", component_id: "r1", terminal_id: "t1" },
      target: { kind: "terminal", component_id: "r1", terminal_id: "t2" },
      waypoints: [{ x: 100, y: 120 }],
    },
  ],
  junctions: [{ id: "j1", position: { x: 100, y: 120 } }],
  analysis: {
    mode: "dc",
    ac_frequency_hz: null,
    t_stop_s: null,
    t_step_s: null,
  },
};

const baseGroups: CircuitGroup[] = [
  { id: "g1", name: "Filter Section", memberIds: ["r1", "w1"] },
];

describe("projectEquality", () => {
  it("detects exact equality for identical circuits and groups", () => {
    const cloneCircuit: CircuitDocument = JSON.parse(JSON.stringify(baseCircuit));
    const cloneGroups: CircuitGroup[] = JSON.parse(JSON.stringify(baseGroups));

    expect(isCircuitAndPresentationEqual(baseCircuit, baseGroups, cloneCircuit, cloneGroups)).toBe(true);
  });

  it("is insensitive to component ordering in arrays", () => {
    const c2: CircuitComponent = {
      id: "c2",
      designator: "C1",
      type: "capacitor",
      parameters: { capacitance: 1e-6, initial_voltage: 0 },
      terminals: [
        { id: "t1", name: "1", order: 0 },
        { id: "t2", name: "2", order: 1 },
      ],
      visual: { position: { x: 200, y: 200 }, rotation: 90, label_visible: true },
    };

    const circA: CircuitDocument = {
      ...baseCircuit,
      components: [baseCircuit.components[0], c2],
    };
    const circB: CircuitDocument = {
      ...baseCircuit,
      components: [c2, baseCircuit.components[0]],
    };

    expect(areComponentsEqual(circA.components, circB.components)).toBe(true);
    expect(isCircuitAndPresentationEqual(circA, baseGroups, circB, baseGroups)).toBe(true);
  });

  it("detects component movement (visual position change)", () => {
    const movedCircuit: CircuitDocument = JSON.parse(JSON.stringify(baseCircuit));
    if (movedCircuit.components[0].visual) {
      movedCircuit.components[0].visual.position.x = 120; // Moved by 20px
    }

    expect(isCircuitAndPresentationEqual(baseCircuit, baseGroups, movedCircuit, baseGroups)).toBe(false);
  });

  it("detects component rotation change", () => {
    const rotatedCircuit: CircuitDocument = JSON.parse(JSON.stringify(baseCircuit));
    if (rotatedCircuit.components[0].visual) {
      rotatedCircuit.components[0].visual.rotation = 90;
    }

    expect(isCircuitAndPresentationEqual(baseCircuit, baseGroups, rotatedCircuit, baseGroups)).toBe(false);
  });

  it("detects component parameter change", () => {
    const editedCircuit: CircuitDocument = JSON.parse(JSON.stringify(baseCircuit));
    editedCircuit.components[0].parameters = { resistance: 2200 };

    expect(isCircuitAndPresentationEqual(baseCircuit, baseGroups, editedCircuit, baseGroups)).toBe(false);
  });

  it("detects connection waypoint changes", () => {
    const routedCircuit: CircuitDocument = JSON.parse(JSON.stringify(baseCircuit));
    routedCircuit.connections[0].waypoints = [{ x: 100, y: 140 }];

    expect(isCircuitAndPresentationEqual(baseCircuit, baseGroups, routedCircuit, baseGroups)).toBe(false);
  });

  it("detects junction changes", () => {
    const jCircuit: CircuitDocument = JSON.parse(JSON.stringify(baseCircuit));
    if (jCircuit.junctions[0].position) {
      jCircuit.junctions[0].position.y = 140;
    }

    expect(isCircuitAndPresentationEqual(baseCircuit, baseGroups, jCircuit, baseGroups)).toBe(false);
  });

  it("detects analysis mode or frequency changes", () => {
    const acCircuit: CircuitDocument = {
      ...baseCircuit,
      analysis: {
        mode: "ac",
        ac_frequency_hz: 1000,
        t_stop_s: null,
        t_step_s: null,
      },
    };

    expect(isCircuitAndPresentationEqual(baseCircuit, baseGroups, acCircuit, baseGroups)).toBe(false);
  });

  it("detects group name and member changes", () => {
    const renamedGroups: CircuitGroup[] = [
      { id: "g1", name: "Renamed Section", memberIds: ["r1", "w1"] },
    ];
    expect(isCircuitAndPresentationEqual(baseCircuit, baseGroups, baseCircuit, renamedGroups)).toBe(false);

    const changedMembers: CircuitGroup[] = [
      { id: "g1", name: "Filter Section", memberIds: ["r1"] },
    ];
    expect(isCircuitAndPresentationEqual(baseCircuit, baseGroups, baseCircuit, changedMembers)).toBe(false);
  });
});
