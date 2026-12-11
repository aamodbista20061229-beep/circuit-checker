import { describe, expect, it } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useCircuitEditor } from "../useCircuitEditor";
import { createEmptyCircuitDocument } from "../../utils/circuitAdapter";
import type { CircuitComponent } from "../../types/circuit";

describe("useCircuitEditor - Groups & Atomic History", () => {
  const createMockCircuit = () => {
    const doc = createEmptyCircuitDocument();
    const comp1: CircuitComponent = {
      id: "c1",
      type: "resistor",
      designator: "R1",
      parameters: { resistance: 1000 },
      terminals: [
        { id: "t1", name: "1", order: 0 },
        { id: "t2", name: "2", order: 1 },
      ],
      visual: { position: { x: 100, y: 100 }, rotation: 0, label_visible: true },
    };
    const comp2: CircuitComponent = {
      id: "c2",
      type: "capacitor",
      designator: "C1",
      parameters: { capacitance: 1e-6, initial_voltage: 0 },
      terminals: [
        { id: "t1", name: "1", order: 0 },
        { id: "t2", name: "2", order: 1 },
      ],
      visual: { position: { x: 200, y: 100 }, rotation: 0, label_visible: true },
    };
    doc.components = [comp1, comp2];
    return doc;
  };

  it("creates a flat group from selected elements", () => {
    const initialDoc = createMockCircuit();
    const { result } = renderHook(() => useCircuitEditor(initialDoc));

    act(() => {
      result.current.setSelectedNodeIds(new Set(["c1", "c2"]));
    });

    let groupId: string | null = null;
    act(() => {
      groupId = result.current.createGroup();
    });

    expect(groupId).toBeDefined();
    expect(result.current.groups).toHaveLength(1);
    expect(result.current.groups[0].name).toBe("Group 1");
    expect(result.current.groups[0].memberIds).toEqual(["c1", "c2"]);
  });

  it("renames a group", () => {
    const initialDoc = createMockCircuit();
    const { result } = renderHook(() => useCircuitEditor(initialDoc));

    act(() => {
      result.current.setSelectedNodeIds(new Set(["c1"]));
    });

    let gId = "";
    act(() => {
      gId = result.current.createGroup()!;
    });

    act(() => {
      result.current.renameGroup(gId, "Input Filter");
    });

    expect(result.current.groups[0].name).toBe("Input Filter");
  });

  it("ungroups a group", () => {
    const initialDoc = createMockCircuit();
    const { result } = renderHook(() => useCircuitEditor(initialDoc));

    act(() => {
      result.current.setSelectedNodeIds(new Set(["c1", "c2"]));
    });

    let gId = "";
    act(() => {
      gId = result.current.createGroup()!;
    });
    expect(result.current.groups).toHaveLength(1);

    act(() => {
      result.current.ungroup(gId);
    });
    expect(result.current.groups).toHaveLength(0);
    // Elements themselves still exist
    expect(result.current.circuit.components).toHaveLength(2);
  });

  it("automatically removes orphaned members and deletes empty groups on entity deletion", () => {
    const initialDoc = createMockCircuit();
    const { result } = renderHook(() => useCircuitEditor(initialDoc));

    act(() => {
      result.current.setSelectedNodeIds(new Set(["c1"]));
    });

    act(() => {
      result.current.createGroup();
    });
    expect(result.current.groups).toHaveLength(1);

    // Delete the only member c1
    act(() => {
      result.current.deleteComponent("c1");
    });

    // Group should be cleaned up automatically since it became empty
    expect(result.current.groups).toHaveLength(0);
  });

  it("performs atomic single-step undo and redo across both circuit and groups", () => {
    const initialDoc = createMockCircuit();
    const { result } = renderHook(() => useCircuitEditor(initialDoc));

    act(() => {
      result.current.setSelectedNodeIds(new Set(["c1", "c2"]));
    });

    act(() => {
      result.current.createGroup();
    });
    expect(result.current.groups).toHaveLength(1);

    // Undo should revert group creation in a single step
    act(() => {
      result.current.undo();
    });
    expect(result.current.groups).toHaveLength(0);

    // Redo should restore the group
    act(() => {
      result.current.redo();
    });
    expect(result.current.groups).toHaveLength(1);
  });
});
