import { describe, expect, it } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { CircuitDocument } from "../../types/circuit";
import type { MeasurementSnapshot } from "../../types/measurements";
import { useMeasurementAnnotations } from "../useMeasurementAnnotations";
import { computeCircuitFingerprint } from "../../utils/measurementContract";

describe("useMeasurementAnnotations hook", () => {
  const mockCircuit: CircuitDocument = {
    schema_version: "1.0",
    circuit_id: "circ_123",
    metadata: {
      name: "Test Circuit",
    },
    analysis: { mode: "dc", ac_frequency_hz: null, t_stop_s: null, t_step_s: null },
    components: [
      {
        id: "r1",
        type: "resistor",
        designator: "R1",
        parameters: { resistance: 1000 },
        visual: null,
        terminals: [
          { id: "r1_t0", name: "r1_t0", order: 0 },
          { id: "r1_t1", name: "r1_t1", order: 1 },
        ],
      },
    ],
    connections: [],
    junctions: [],
  };

  const mockSnapshot: MeasurementSnapshot = {
    runId: "run_1",
    mode: "dc",
    completedAt: new Date().toISOString(),
    circuitId: "circ_123",
    circuitFingerprint: computeCircuitFingerprint(mockCircuit),
    connectivity: {
      nodes: {
        n1: {
          id: "n1",
          is_ground: false,
          anchor: "r1:r1_t0",
          terminals: [{ component_id: "r1", terminal_id: "r1_t0" }],
          junction_ids: [],
        },
      },
      terminal_nodes: { r1: { r1_t0: "n1" } },
      junction_nodes: {},
    },
    nodeVoltages: { n1: { kind: "scalar", value: 5.0 } },
    branchCurrents: { r1: { kind: "scalar", value: 0.005 } },
    componentVoltages: { r1: { kind: "scalar", value: 5.0 } },
    componentPowers: { r1: { kind: "scalar", value: 0.025 } },
  };

  it("initializes with default preferences and current staleness state", () => {
    const { result } = renderHook(() =>
      useMeasurementAnnotations({ circuit: mockCircuit, snapshot: mockSnapshot }),
    );

    expect(result.current.globalVisible).toBe(true);
    expect(result.current.isCurrent).toBe(true);
  });

  it("toggles component measurement annotations", () => {
    const { result } = renderHook(() =>
      useMeasurementAnnotations({ circuit: mockCircuit, snapshot: mockSnapshot }),
    );

    expect(result.current.preferences.components.r1?.voltage).toBeUndefined();

    act(() => {
      result.current.toggleComponentAnnotation("r1", "voltage");
    });

    expect(result.current.preferences.components.r1?.voltage).toBe(true);

    act(() => {
      result.current.toggleComponentAnnotation("r1", "voltage");
    });

    expect(result.current.preferences.components.r1?.voltage).toBe(false);
  });

  it("shows all and hides all component annotations", () => {
    const { result } = renderHook(() =>
      useMeasurementAnnotations({ circuit: mockCircuit, snapshot: mockSnapshot }),
    );

    act(() => {
      result.current.showAllComponentAnnotations("r1");
    });

    expect(result.current.preferences.components.r1).toEqual({
      voltage: true,
      current: true,
      power: true,
    });
    expect(result.current.globalVisible).toBe(true);

    act(() => {
      result.current.hideAllComponentAnnotations("r1");
    });

    expect(result.current.preferences.components.r1).toEqual({
      voltage: false,
      current: false,
      power: false,
    });
  });

  it("handles node renaming with deterministic anchor + terminal membership identity", () => {
    const { result } = renderHook(() =>
      useMeasurementAnnotations({ circuit: mockCircuit, snapshot: mockSnapshot }),
    );

    act(() => {
      result.current.renameNode("r1:r1_t0", ["r1:r1_t0"], "V_IN");
    });

    expect(result.current.resolvedNodeNamesByAnchor.get("r1:r1_t0")).toBe("V_IN");
    expect(result.current.nodeNamesById.get("n1")).toBe("V_IN");

    // If node membership changes (e.g. net merged or split with different terminals),
    // the name becomes unresolved
    const alteredSnapshot: MeasurementSnapshot = {
      ...mockSnapshot,
      connectivity: {
        ...mockSnapshot.connectivity,
        nodes: {
          n1: {
            ...mockSnapshot.connectivity.nodes.n1,
            terminals: [
              { component_id: "r1", terminal_id: "r1_t0" },
              { component_id: "r2", terminal_id: "r2_t0" }, // Added terminal
            ],
          },
        },
      },
    };

    const { result: alteredResult } = renderHook(() =>
      useMeasurementAnnotations({
        circuit: mockCircuit,
        snapshot: alteredSnapshot,
      }),
    );

    // Should NOT transfer to altered net
    expect(alteredResult.current.resolvedNodeNamesByAnchor.get("r1:r1_t0")).toBeUndefined();
    expect(alteredResult.current.nodeNamesById.get("n1")).toBe("n1");
  });

  it("marks isCurrent false when circuit has electrical changes without new simulation", () => {
    const modifiedCircuit: CircuitDocument = {
      ...mockCircuit,
      components: [
        {
          id: "r1",
          type: "resistor",
          designator: "R1",
          parameters: { resistance: 2000 }, // Electrical change!
          visual: null,
          terminals: [
            { id: "r1_t0", name: "r1_t0", order: 0 },
            { id: "r1_t1", name: "r1_t1", order: 1 },
          ],
        },
      ],
    };

    const { result } = renderHook(() =>
      useMeasurementAnnotations({
        circuit: modifiedCircuit,
        snapshot: mockSnapshot, // Old snapshot with old fingerprint
      }),
    );

    expect(result.current.isCurrent).toBe(false);
  });
});
