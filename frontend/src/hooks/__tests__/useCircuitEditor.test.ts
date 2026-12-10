import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  applyDisplayParamsToComponent,
  areFrequenciesEqual,
  componentToDisplayParams,
  createDefaultComponent,
  createEmptyCircuitDocument,
  getComponentDimensions,
  getEndpointPosition,
  getTerminalPositions,
  projectCircuitToReactFlow,
  snapToGrid,
  splitWireAtJunction,
} from "../../utils/circuitAdapter";
import { useCircuitEditor } from "../useCircuitEditor";
import type { ComponentType } from "../../types/workspace";

const ALL_EIGHT_TYPES: ComponentType[] = [
  "RESISTOR",
  "CAPACITOR",
  "INDUCTOR",
  "DC_VOLTAGE_SOURCE",
  "AC_VOLTAGE_SOURCE",
  "DC_CURRENT_SOURCE",
  "AC_CURRENT_SOURCE",
  "GROUND",
];

describe("circuitAdapter & CircuitDocument schema compatibility", () => {
  it("creates all 8 V1 component types with unique designators and exact terminal counts", () => {
    const doc = createEmptyCircuitDocument("Test");
    for (const t of ALL_EIGHT_TYPES) {
      const c = createDefaultComponent(t, { x: 100, y: 200 }, doc.components);
      doc.components.push(c);
    }
    expect(doc.components).toHaveLength(8);
    const designators = new Set(doc.components.map((c) => c.designator));
    expect(designators.size).toBe(8);

    const gnd = doc.components.find((c) => c.type === "ground");
    expect(gnd?.terminals).toHaveLength(1);
    for (const c of doc.components.filter((x) => x.type !== "ground")) {
      expect(c.terminals).toHaveLength(2);
    }
  });

  it("converts display units to SI and back without mutating visual metadata", () => {
    const r = createDefaultComponent("RESISTOR", { x: 50, y: 60 }, [], "r1");
    const updated = applyDisplayParamsToComponent(r, { value: 4.7, unit: "kΩ" });
    expect(updated.type).toBe("resistor");
    if (updated.type === "resistor") {
      expect(updated.parameters.resistance).toBeCloseTo(4700);
    }
    expect(updated.visual).toEqual(r.visual);

    const c = createDefaultComponent("CAPACITOR", { x: 10, y: 20 }, [], "c1");
    const disp = componentToDisplayParams(c);
    expect(disp.unit).toBe("µF");
    expect(disp.value).toBeCloseTo(1);
  });

  it("projects CircuitDocument to React Flow nodes and edges deterministically", () => {
    const doc = createEmptyCircuitDocument("Proj");
    const r1 = createDefaultComponent("RESISTOR", { x: 10, y: 20 }, [], "r1");
    const g1 = createDefaultComponent("GROUND", { x: 100, y: 200 }, [r1], "g1");
    doc.components.push(r1, g1);
    doc.junctions.push({ id: "j1", position: { x: 50, y: 50 } });
    doc.connections.push({
      id: "w1",
      source: { kind: "terminal", component_id: "r1", terminal_id: r1.terminals[0].id },
      target: { kind: "junction", junction_id: "j1" },
      waypoints: [],
    });

    const { nodes, edges } = projectCircuitToReactFlow(doc, "r1", null);
    expect(nodes).toHaveLength(3);
    expect(edges).toHaveLength(1);
    expect(nodes.find((n) => n.id === "r1")?.selected).toBe(true);
    expect(edges[0].sourceHandle).toBe(r1.terminals[0].id);
    expect(edges[0].targetHandle).toBe("junc");
  });

  it("snaps positions to the 20px workspace grid", () => {
    expect(snapToGrid({ x: 11, y: 29 })).toEqual({ x: 20, y: 20 });
    expect(snapToGrid({ x: -12, y: 49 })).toEqual({ x: -20, y: 40 });
    expect(snapToGrid({ x: 100, y: 200 })).toEqual({ x: 100, y: 200 });
  });

  it("preserves terminal IDs and wire endpoints when component or ground rotates", () => {
    const doc = createEmptyCircuitDocument("Rot");
    const r1 = createDefaultComponent("RESISTOR", { x: 100, y: 100 }, [], "r1");
    const g1 = createDefaultComponent("GROUND", { x: 200, y: 100 }, [r1], "g1");
    doc.components.push(r1, g1);
    doc.connections.push({
      id: "w1",
      source: { kind: "terminal", component_id: "r1", terminal_id: r1.terminals[1].id },
      target: { kind: "terminal", component_id: "g1", terminal_id: g1.terminals[0].id },
      waypoints: [],
    });

    // Simulate +90° CW and -90° CCW rotation on resistor and ground
    doc.components[0] = {
      ...r1,
      visual: { position: r1.visual!.position, rotation: 90, label_visible: true },
    };
    doc.components[1] = {
      ...g1,
      visual: { position: g1.visual!.position, rotation: 270, label_visible: true },
    };

    const { edges } = projectCircuitToReactFlow(doc, null, null);
    expect(edges[0].sourceHandle).toBe(r1.terminals[1].id);
    expect(edges[0].targetHandle).toBe(g1.terminals[0].id);
  });

  it("enforces 80x40 (two-terminal) and 40x40 (ground) geometry aligned to 10px and 20px grids at all rotations", () => {
    const center = { x: 100, y: 200 };
    for (const t of ALL_EIGHT_TYPES) {
      const c = createDefaultComponent(t, center, []);
      const dims = getComponentDimensions(c.type);
      if (c.type === "ground") {
        expect(dims).toEqual({ width: 40, height: 40 });
      } else {
        expect(dims).toEqual({ width: 80, height: 40 });
      }

      for (const rot of [0, 90, 180, 270]) {
        const terms = getTerminalPositions(c.type, center, rot);
        for (const pt of terms) {
          expect(pt.x % 10).toBe(0);
          expect(pt.y % 10).toBe(0);
          expect(pt.x % 20).toBe(0);
          expect(pt.y % 20).toBe(0);
        }
      }
    }
  });

  it("swaps the measured node box and keeps handles on rotated lead tips", () => {
    const center = { x: 100, y: 100 };

    expect(getComponentDimensions("resistor", 0)).toEqual({
      width: 80,
      height: 40,
    });
    expect(getComponentDimensions("resistor", 90)).toEqual({
      width: 40,
      height: 80,
    });
    expect(getComponentDimensions("resistor", 270)).toEqual({
      width: 40,
      height: 80,
    });
    expect(getComponentDimensions("resistor", 180)).toEqual({
      width: 80,
      height: 40,
    });

    expect(getTerminalPositions("resistor", center, 0)).toEqual([
      { x: 60, y: 100 },
      { x: 140, y: 100 },
    ]);
    expect(getTerminalPositions("resistor", center, 90)).toEqual([
      { x: 100, y: 60 },
      { x: 100, y: 140 },
    ]);
    expect(getTerminalPositions("resistor", center, 180)).toEqual([
      { x: 140, y: 100 },
      { x: 60, y: 100 },
    ]);
    expect(getTerminalPositions("resistor", center, 270)).toEqual([
      { x: 100, y: 140 },
      { x: 100, y: 60 },
    ]);

    // Every terminal must sit exactly on the matching outer edge of the
    // rotated node box so the React Flow Handle centre and lead tip coincide.
    for (const rotation of [0, 90, 180, 270]) {
      const { width, height } = getComponentDimensions("resistor", rotation);
      const halfWidth = width / 2;
      const halfHeight = height / 2;
      for (const terminal of getTerminalPositions("resistor", center, rotation)) {
        const dx = terminal.x - center.x;
        const dy = terminal.y - center.y;
        const onEdge =
          Math.abs(Math.abs(dx) - halfWidth) < 1e-9 ||
          Math.abs(Math.abs(dy) - halfHeight) < 1e-9;
        expect(onEdge).toBe(true);
      }
    }
  });

  it("rotates ground's single terminal around the 40x40 node box", () => {
    const center = { x: 100, y: 100 };

    expect(getTerminalPositions("ground", center, 0)).toEqual([
      { x: 100, y: 80 },
    ]);
    expect(getTerminalPositions("ground", center, 90)).toEqual([
      { x: 120, y: 100 },
    ]);
    expect(getTerminalPositions("ground", center, 180)).toEqual([
      { x: 100, y: 120 },
    ]);
    expect(getTerminalPositions("ground", center, 270)).toEqual([
      { x: 80, y: 100 },
    ]);
  });
});

describe("wire splitting and junction insertion", () => {
  const buildFixture = () => {
    const doc = createEmptyCircuitDocument("Junction");
    const r1 = createDefaultComponent("RESISTOR", { x: 100, y: 100 }, [], "r1");
    const r2 = createDefaultComponent("RESISTOR", { x: 300, y: 100 }, [r1], "r2");
    doc.components.push(r1, r2);
    doc.connections.push({
      id: "wire_main",
      source: { kind: "terminal", component_id: "r1", terminal_id: r1.terminals[1].id },
      target: { kind: "terminal", component_id: "r2", terminal_id: r2.terminals[0].id },
      waypoints: [
        { x: 180, y: 100 },
        { x: 220, y: 100 },
      ],
    });
    return { doc, r1, r2 };
  };

  it("splits a wire at the projected point while preserving identity and waypoints", () => {
    const { doc, r1, r2 } = buildFixture();

    const next = splitWireAtJunction(doc, "wire_main", { x: 200, y: 100 }, "j1");

    expect(next).not.toBeNull();
    expect(next?.junctions).toEqual([{ id: "j1", position: { x: 200, y: 100 } }]);
    expect(next?.connections).toHaveLength(2);

    const first = next!.connections[0];
    const second = next!.connections[1];

    expect(first.id).toBe("wire_main");
    expect(first.source).toEqual({
      kind: "terminal",
      component_id: "r1",
      terminal_id: r1.terminals[1].id,
    });
    expect(first.target).toEqual({ kind: "junction", junction_id: "j1" });
    expect(first.waypoints).toEqual([{ x: 180, y: 100 }]);

    expect(second.id).toBe("wire_main__b");
    expect(second.source).toEqual({ kind: "junction", junction_id: "j1" });
    expect(second.target).toEqual({
      kind: "terminal",
      component_id: "r2",
      terminal_id: r2.terminals[0].id,
    });
    expect(second.waypoints).toEqual([{ x: 220, y: 100 }]);
  });

  it("avoids segment id collisions when the same wire is split repeatedly", () => {
    const { doc, r1, r2 } = buildFixture();
    doc.connections.push({
      id: "wire_main__b",
      source: { kind: "terminal", component_id: "r1", terminal_id: r1.terminals[0].id },
      target: { kind: "terminal", component_id: "r2", terminal_id: r2.terminals[1].id },
      waypoints: [],
    });

    const next = splitWireAtJunction(doc, "wire_main", { x: 200, y: 100 }, "j2");

    expect(next?.connections.map((wire) => wire.id)).toEqual([
      "wire_main",
      "wire_main__b2",
      "wire_main__b",
    ]);
  });

  it("inserts an undoable, connected junction through the editor hook", () => {
    const { doc } = buildFixture();
    const { result } = renderHook(() => useCircuitEditor(doc));

    expect(result.current.canUndo).toBe(false);

    act(() => {
      result.current.insertJunctionOnWire(
        "wire_main",
        { x: 200, y: 100 },
        "j1",
      );
    });

    expect(result.current.circuit.junctions).toHaveLength(1);
    expect(result.current.circuit.connections).toHaveLength(2);
    expect(result.current.selectedJunctionId).toBe("j1");
    expect(result.current.selectedComponentId).toBeNull();
    expect(result.current.canUndo).toBe(true);

    // Connectivity is preserved through the new junction.
    const endpoints = result.current.circuit.connections.map((wire) => [
      getEndpointPosition(result.current.circuit, wire.source),
      getEndpointPosition(result.current.circuit, wire.target),
    ]);
    expect(endpoints).toEqual([
      [
        { x: 140, y: 100 },
        { x: 200, y: 100 },
      ],
      [
        { x: 200, y: 100 },
        { x: 260, y: 100 },
      ],
    ]);

    act(() => result.current.undo());

    expect(result.current.circuit.connections).toHaveLength(1);
    expect(result.current.circuit.connections[0].id).toBe("wire_main");
    expect(result.current.circuit.junctions).toHaveLength(0);
    expect(result.current.canRedo).toBe(true);

    act(() => result.current.redo());

    expect(result.current.circuit.connections).toHaveLength(2);
    expect(result.current.circuit.junctions).toHaveLength(1);
  });

  it("does nothing when the wire no longer exists", () => {
    const { doc } = buildFixture();
    const { result } = renderHook(() => useCircuitEditor(doc));

    let inserted: string | null = null;
    act(() => {
      inserted = result.current.insertJunctionOnWire(
        "missing_wire",
        { x: 200, y: 100 },
        "j1",
      );
    });

    expect(inserted).toBeNull();
    expect(result.current.circuit.connections).toHaveLength(1);
    expect(result.current.circuit.junctions).toHaveLength(0);
    expect(result.current.canUndo).toBe(false);
  });
});

describe("Shift+A and selection state management", () => {
  it("selects all components, junctions, and wires, and derives mutual exclusive accessors", () => {
    const doc = createEmptyCircuitDocument("MultiSelectDoc");
    const r1 = createDefaultComponent("RESISTOR", { x: 100, y: 100 }, [], "r1");
    const r2 = createDefaultComponent("RESISTOR", { x: 200, y: 100 }, [r1], "r2");
    doc.components.push(r1, r2);
    doc.junctions.push({ id: "j1", position: { x: 150, y: 100 } });
    doc.connections.push({
      id: "w1",
      source: { kind: "terminal", component_id: "r1", terminal_id: "t2" },
      target: { kind: "junction", junction_id: "j1" },
      waypoints: [],
    });

    const { result } = renderHook(() => useCircuitEditor(doc));

    // Initially no selection
    expect(result.current.selectedNodeIds.size).toBe(0);
    expect(result.current.selectedEdgeIds.size).toBe(0);
    expect(result.current.selectedComponentId).toBeNull();
    expect(result.current.selectedJunctionId).toBeNull();
    expect(result.current.selectedConnectionId).toBeNull();

    // Select all via selectAll()
    act(() => {
      result.current.selectAll();
    });

    expect(result.current.selectedNodeIds.size).toBe(3); // r1, r2, j1
    expect(result.current.selectedEdgeIds.size).toBe(1); // w1
    // Because multiple nodes are selected, single-selection accessors are null
    expect(result.current.selectedComponentId).toBeNull();
    expect(result.current.selectedJunctionId).toBeNull();
    expect(result.current.selectedConnectionId).toBe("w1"); // only 1 edge

    // Select single component
    act(() => {
      result.current.setSelectedComponentId("r1");
    });
    expect(result.current.selectedComponentId).toBe("r1");
    expect(result.current.selectedJunctionId).toBeNull();
    expect(result.current.selectedConnectionId).toBeNull();

    // Select single junction
    act(() => {
      result.current.setSelectedComponentId("j1");
    });
    expect(result.current.selectedComponentId).toBeNull();
    expect(result.current.selectedJunctionId).toBe("j1");
    expect(result.current.selectedConnectionId).toBeNull();

    // Clear selection
    act(() => {
      result.current.clearSelection();
    });
    expect(result.current.selectedNodeIds.size).toBe(0);
    expect(result.current.selectedEdgeIds.size).toBe(0);
    expect(result.current.selectedComponentId).toBeNull();
    expect(result.current.selectedJunctionId).toBeNull();
  });
});

describe("Ctrl+C / Ctrl+V Clipboard Operations", () => {
  it("copies selected components and internal wires, assigns unique designators and rigid offsets, and supports single-step undo", () => {
    const doc = createEmptyCircuitDocument("ClipboardDoc");
    const r1 = createDefaultComponent("RESISTOR", { x: 100, y: 100 }, [], "r1");
    const r2 = createDefaultComponent("RESISTOR", { x: 200, y: 100 }, [r1], "r2");
    const r3 = createDefaultComponent("RESISTOR", { x: 300, y: 100 }, [r1, r2], "r3");
    doc.components.push(r1, r2, r3);

    // w_internal: connects r1 to r2 (both will be selected)
    // w_external: connects r2 to r3 (r3 will not be selected)
    doc.connections.push(
      {
        id: "w_internal",
        source: { kind: "terminal", component_id: "r1", terminal_id: "t2" },
        target: { kind: "terminal", component_id: "r2", terminal_id: "t1" },
        waypoints: [],
      },
      {
        id: "w_external",
        source: { kind: "terminal", component_id: "r2", terminal_id: "t2" },
        target: { kind: "terminal", component_id: "r3", terminal_id: "t1" },
        waypoints: [],
      },
    );

    const { result } = renderHook(() => useCircuitEditor(doc));

    // Select r1, r2 and both wires
    act(() => {
      result.current.selectElements(["r1", "r2"], ["w_internal", "w_external"]);
    });

    expect(result.current.canPaste).toBe(false);

    // Copy selection
    act(() => {
      result.current.copySelection();
    });

    expect(result.current.canPaste).toBe(true);

    // Paste once
    act(() => {
      const pasted = result.current.pasteClipboard();
      expect(pasted).toBe(true);
    });

    // We started with 3 components (R1, R2, R3).
    // Copied 2 resistors (R1, R2), so pasted should get R4 and R5 with sequential unique designators!
    expect(result.current.circuit.components).toHaveLength(5);
    const designators = result.current.circuit.components.map((c) => c.designator);
    expect(designators).toContain("R1");
    expect(designators).toContain("R2");
    expect(designators).toContain("R3");
    expect(designators).toContain("R4");
    expect(designators).toContain("R5");

    // Internal connection w_internal was preserved (duplicated with new ID and remapped terminal IDs)
    // External connection w_external had endpoint r3 not selected, so it was excluded!
    expect(result.current.circuit.connections).toHaveLength(3); // 2 original + 1 duplicated internal

    // The newly pasted components have rigid translation offset of +20, +20
    const pastedR1 = result.current.circuit.components.find((c) => c.designator === "R4");
    const pastedR2 = result.current.circuit.components.find((c) => c.designator === "R5");
    expect(pastedR1?.visual?.position).toEqual({ x: 120, y: 120 });
    expect(pastedR2?.visual?.position).toEqual({ x: 220, y: 120 });

    // The pasted elements are now selected
    expect(result.current.selectedNodeIds.has(pastedR1!.id)).toBe(true);
    expect(result.current.selectedNodeIds.has(pastedR2!.id)).toBe(true);
    expect(result.current.selectedNodeIds.size).toBe(2);

    // Test second paste (cascade offset +40, +40)
    act(() => {
      result.current.pasteClipboard();
    });

    expect(result.current.circuit.components).toHaveLength(7);
    const pastedR1_second = result.current.circuit.components.find((c) => c.designator === "R6");
    expect(pastedR1_second?.visual?.position).toEqual({ x: 140, y: 140 });

    // Test single-step undo for the second paste
    act(() => {
      result.current.undo();
    });
    expect(result.current.circuit.components).toHaveLength(5);
    expect(result.current.circuit.components.some((c) => c.designator === "R6")).toBe(false);

    // Test single-step undo for the first paste
    act(() => {
      result.current.undo();
    });
    expect(result.current.circuit.components).toHaveLength(3);
    expect(result.current.circuit.connections).toHaveLength(2);
  });

  it("deletes multiple selected elements in one atomic step and single undo restores them all", () => {
    const { result } = renderHook(() => useCircuitEditor());

    act(() => {
      result.current.placeComponent("RESISTOR", { x: 100, y: 100 }, "res_1");
      result.current.placeComponent("RESISTOR", { x: 200, y: 100 }, "res_2");
      result.current.placeComponent("RESISTOR", { x: 300, y: 100 }, "res_3");
    });
    act(() => {
      result.current.connectEndpoints(
        { kind: "terminal", component_id: "res_1", terminal_id: "2" },
        { kind: "terminal", component_id: "res_2", terminal_id: "1" },
        "wire_12",
      );
      result.current.connectEndpoints(
        { kind: "terminal", component_id: "res_2", terminal_id: "2" },
        { kind: "terminal", component_id: "res_3", terminal_id: "1" },
        "wire_23",
      );
    });

    expect(result.current.circuit.components).toHaveLength(3);
    expect(result.current.circuit.connections).toHaveLength(2);

    // Delete res_1 and res_2 and wire_12 atomically
    act(() => {
      result.current.deleteSelectedElements(new Set(["res_1", "res_2"]), new Set(["wire_12"]));
    });

    // Only res_3 should remain, wire_12 is gone, wire_23 is also cleaned up because res_2 was deleted
    expect(result.current.circuit.components).toHaveLength(1);
    expect(result.current.circuit.components[0].id).toBe("res_3");
    expect(result.current.circuit.connections).toHaveLength(0);

    // One undo restores the entire previous state!
    act(() => {
      result.current.undo();
    });

    expect(result.current.circuit.components).toHaveLength(3);
    expect(result.current.circuit.connections).toHaveLength(2);
  });

  it("updates wire waypoints independently and supports undo/redo", () => {
    const { result } = renderHook(() => useCircuitEditor());

    act(() => {
      result.current.placeComponent("RESISTOR", { x: 100, y: 100 }, "res_1");
      result.current.placeComponent("RESISTOR", { x: 300, y: 100 }, "res_2");
    });
    act(() => {
      result.current.connectEndpoints(
        { kind: "terminal", component_id: "res_1", terminal_id: "2" },
        { kind: "terminal", component_id: "res_2", terminal_id: "1" },
        "wire_1",
      );
    });

    expect(result.current.circuit.connections[0].waypoints).toEqual([]);

    // Update waypoints
    const newWaypoints = [
      { x: 160, y: 100 },
      { x: 160, y: 160 },
      { x: 260, y: 160 },
      { x: 260, y: 100 },
    ];
    act(() => {
      result.current.updateWireWaypoints("wire_1", newWaypoints);
    });

    expect(result.current.circuit.connections[0].waypoints).toEqual(newWaypoints);

    // Undo reverts waypoints to empty array
    act(() => {
      result.current.undo();
    });
    expect(result.current.circuit.connections[0].waypoints).toEqual([]);

    // Redo restores waypoints
    act(() => {
      result.current.redo();
    });
    expect(result.current.circuit.connections[0].waypoints).toEqual(newWaypoints);
  });

  it("places Ground attached to a wire segment by splitting the wire, creating a junction, and attaching Ground", () => {
    const { result } = renderHook(() => useCircuitEditor());

    act(() => {
      result.current.placeComponent("RESISTOR", { x: 100, y: 100 }, "res_1");
      result.current.placeComponent("RESISTOR", { x: 300, y: 100 }, "res_2");
    });
    act(() => {
      result.current.connectEndpoints(
        { kind: "terminal", component_id: "res_1", terminal_id: "2" },
        { kind: "terminal", component_id: "res_2", terminal_id: "1" },
        "wire_main",
      );
    });

    expect(result.current.circuit.components).toHaveLength(2);
    expect(result.current.circuit.connections).toHaveLength(1);
    expect(result.current.circuit.junctions).toHaveLength(0);

    // Place Ground attached to the wire segment at (200, 100)
    act(() => {
      result.current.placeGroundAttached(
        { x: 200, y: 100 },
        0,
        {
          kind: "segment",
          connectionId: "wire_main",
          position: { x: 200, y: 100 },
        },
      );
    });

    // We should now have 3 components (2 resistors + 1 ground)
    expect(result.current.circuit.components).toHaveLength(3);
    const gnd = result.current.circuit.components.find((c) => c.type === "ground");
    expect(gnd).toBeDefined();

    // A junction should have been created at (200, 100)
    expect(result.current.circuit.junctions).toHaveLength(1);
    const junc = result.current.circuit.junctions[0];
    expect(junc.position).toEqual({ x: 200, y: 100 });

    // The original wire should be split into 2 wires connected to the junction,
    // plus 1 branch wire connecting Ground to the junction = 3 connections total
    expect(result.current.circuit.connections).toHaveLength(3);

    // All 3 connections connect to this junction
    const juncConns = result.current.circuit.connections.filter(
      (c) =>
        (c.source.kind === "junction" && c.source.junction_id === junc.id) ||
        (c.target.kind === "junction" && c.target.junction_id === junc.id),
    );
    expect(juncConns).toHaveLength(3);

    // Test deleting the Ground component: should preserve the junction and the two resistor-junction wires!
    act(() => {
      result.current.deleteSelectedElements(new Set([gnd!.id]), new Set());
    });

    expect(result.current.circuit.components).toHaveLength(2);
    // Junction remains
    expect(result.current.circuit.junctions).toHaveLength(1);
    // 2 connections remain (the original path between res_1 and res_2 through junction)
    expect(result.current.circuit.connections).toHaveLength(2);

    // Undo deletion restores the ground
    act(() => {
      result.current.undo();
    });
    expect(result.current.circuit.components).toHaveLength(3);
    expect(result.current.circuit.connections).toHaveLength(3);

    // Undo ground placement restores original single un-split wire!
    act(() => {
      result.current.undo();
    });
    expect(result.current.circuit.components).toHaveLength(2);
    expect(result.current.circuit.junctions).toHaveLength(0);
    expect(result.current.circuit.connections).toHaveLength(1);
    expect(result.current.circuit.connections[0].id).toBe("wire_main");
  });

  it("places Ground attached to a terminal and to a junction directly without splitting", () => {
    const { result } = renderHook(() => useCircuitEditor());

    act(() => {
      result.current.placeComponent("RESISTOR", { x: 100, y: 100 }, "res_1");
      result.current.addJunction({ x: 100, y: 200 }, "junc_1");
    });

    // Attach Ground to terminal 1 of res_1
    act(() => {
      result.current.placeGroundAttached(
        { x: 100, y: 100 },
        0,
        {
          kind: "terminal",
          componentId: "res_1",
          terminalId: "1",
        },
      );
    });

    expect(result.current.circuit.components).toHaveLength(2);
    expect(result.current.circuit.connections).toHaveLength(1);
    expect(result.current.circuit.connections[0].target).toEqual({
      kind: "terminal",
      component_id: "res_1",
      terminal_id: "1",
    });

    // Attach second Ground to junc_1
    act(() => {
      result.current.placeGroundAttached(
        { x: 100, y: 200 },
        0,
        {
          kind: "junction",
          junctionId: "junc_1",
        },
      );
    });

    expect(result.current.circuit.components).toHaveLength(3);
    expect(result.current.circuit.connections).toHaveLength(2);
    const juncWire = result.current.circuit.connections.find(
      (c) => c.target.kind === "junction" && c.target.junction_id === "junc_1",
    );
    expect(juncWire).toBeDefined();
  });

  it("places Ground on wire intermediate grid point, correctly anchoring pin and splitting wire", () => {
    const { result } = renderHook(() => useCircuitEditor());

    let junc1Id = "";
    let junc2Id = "";
    act(() => {
      junc1Id = result.current.addJunction({ x: 20, y: 100 });
      junc2Id = result.current.addJunction({ x: 180, y: 100 });
      result.current.connectEndpoints(
        { kind: "junction", junction_id: junc1Id },
        { kind: "junction", junction_id: junc2Id },
        "wire_h",
      );
    });

    expect(result.current.circuit.connections).toHaveLength(1);

    // Place Ground at intermediate grid point (100, 100) on wire_h
    let gnd1Id = "";
    act(() => {
      gnd1Id = result.current.placeGroundAttached(
        { x: 100, y: 100 },
        0, // rotation 0 -> pin offset (0, -20)
        {
          kind: "segment",
          connectionId: "wire_h",
          position: { x: 100, y: 100 },
        },
      );
    });

    expect(gnd1Id).toBeTruthy();
    const gndComp = result.current.circuit.components.find((c) => c.id === gnd1Id);
    expect(gndComp).toBeDefined();
    expect(gndComp?.designator).toBe("GND1");
    // Ground center must be offset so its terminal pin lands exactly at (100, 100)
    // Pin offset at 0 deg is (0, -20). Center = (100 - 0, 100 - (-20)) = (100, 120)
    expect(gndComp?.visual?.position).toEqual({ x: 100, y: 120 });
    const terms = getTerminalPositions("ground", gndComp!.visual!.position, 0);
    expect(terms[0]).toEqual({ x: 100, y: 100 });

    // Wire must be split into two segments through the new junction, plus branch wire to ground
    expect(result.current.circuit.junctions).toHaveLength(3); // junc1, junc2, new junction at (100, 100)
    const midJunc = result.current.circuit.junctions.find(
      (j) => j.position?.x === 100 && j.position?.y === 100,
    );
    expect(midJunc).toBeDefined();
    expect(result.current.circuit.connections).toHaveLength(3); // wire_h, wire_h__b, branch to ground

    // Placing another Ground at that same coordinate reuses the existing junction
    let gnd2Id = "";
    act(() => {
      gnd2Id = result.current.placeGroundAttached(
        { x: 100, y: 100 },
        0,
        {
          kind: "segment",
          connectionId: "wire_h",
          position: { x: 100, y: 100 },
        },
      );
    });

    expect(gnd2Id).toBeTruthy();
    expect(result.current.circuit.components).toHaveLength(2);
    // Junction count does NOT increase because the junction at (100, 100) is reused
    expect(result.current.circuit.junctions).toHaveLength(3);
    const secondGndComp = result.current.circuit.components.find((c) => c.id === gnd2Id);
    expect(secondGndComp).toBeDefined();
    expect(secondGndComp?.designator).toBe("GND2");
    expect(secondGndComp?.visual?.position).toEqual({ x: 100, y: 120 });
  });

  describe("Task 14C Phase 1: AC Source Defaults & Editor Frequency Lifecycle", () => {
    it("initializes createEmptyCircuitDocument in valid DC mode with null AC and transient parameters", () => {
      const doc = createEmptyCircuitDocument("Empty Test");
      expect(doc.analysis.mode).toBe("dc");
      expect(doc.analysis.ac_frequency_hz).toBeNull();
      expect(doc.analysis.t_stop_s).toBeNull();
      expect(doc.analysis.t_step_s).toBeNull();
    });

    it("defaults AC voltage source and AC current source physical frequency to 1000 Hz outside AC mode", () => {
      const vac = createDefaultComponent("AC_VOLTAGE_SOURCE", { x: 0, y: 0 }, []);
      const iac = createDefaultComponent("AC_CURRENT_SOURCE", { x: 0, y: 0 }, []);
      expect(vac.type).toBe("ac_voltage_source");
      expect(iac.type).toBe("ac_current_source");
      if (vac.type === "ac_voltage_source") {
        expect(vac.parameters.frequency).toBe(1000);
      }
      if (iac.type === "ac_current_source") {
        expect(iac.parameters.frequency).toBe(1000);
      }
    });

    it("correctly compares frequencies with unified relative/absolute tolerance helper", () => {
      expect(areFrequenciesEqual(1000, 1000)).toBe(true);
      expect(areFrequenciesEqual(1000, 1000.0000001)).toBe(true);
      expect(areFrequenciesEqual(1000, 1001)).toBe(false);
      expect(areFrequenciesEqual(1e6, 1e6 + 0.1)).toBe(true);
      expect(areFrequenciesEqual(1e6, 1e6 + 2)).toBe(false);
      expect(areFrequenciesEqual(NaN, 1000)).toBe(false);
      expect(areFrequenciesEqual(Infinity, Infinity)).toBe(false);
    });

    it("inherits active AC analysis frequency when placing AC sources in AC mode", () => {
      const { result } = renderHook(() => useCircuitEditor());

      // Enter AC mode at 500 Hz
      act(() => {
        result.current.setAnalysisMode("ac");
        result.current.setCommonAcFrequency(500);
      });
      expect(result.current.circuit.analysis.mode).toBe("ac");
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(500);

      // Place AC voltage source
      act(() => {
        result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
      });
      const vac = result.current.circuit.components[0];
      expect(vac?.type).toBe("ac_voltage_source");
      if (vac?.type === "ac_voltage_source") {
        expect(vac.parameters.frequency).toBe(500);
      }

      // Place AC current source afterward
      act(() => {
        result.current.placeComponent("AC_CURRENT_SOURCE", { x: 200, y: 100 });
      });
      const iac = result.current.circuit.components[1];
      expect(iac?.type).toBe("ac_current_source");
      if (iac?.type === "ac_current_source") {
        expect(iac.parameters.frequency).toBe(500);
      }

      // Both sources and analysis must remain strictly synchronized at 500 Hz
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(500);
    });

    it("places new AC sources at 1000 Hz when outside AC mode (e.g. DC mode)", () => {
      const { result } = renderHook(() => useCircuitEditor());
      expect(result.current.circuit.analysis.mode).toBe("dc");

      let vacId = "";
      act(() => {
        vacId = result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
      });
      const vac = result.current.circuit.components.find((c) => c.id === vacId);
      if (vac?.type === "ac_voltage_source") {
        expect(vac.parameters.frequency).toBe(1000);
      }
    });

    it("adopts first valid physical AC source frequency when entering AC mode with no prior analysis frequency", () => {
      const { result } = renderHook(() => useCircuitEditor());

      // Place an AC voltage source in DC mode, customize its frequency to 250 Hz
      let vacId = "";
      act(() => {
        vacId = result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
      });
      act(() => {
        result.current.updateComponentParams(vacId, {
          value: 10,
          unit: "V",
          secondaryValue: 250,
          secondaryUnit: "Hz",
        });
      });

      // Switch to AC mode
      act(() => {
        result.current.setAnalysisMode("ac");
      });

      expect(result.current.circuit.analysis.mode).toBe("ac");
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(250);
      expect(result.current.circuit.analysis.t_stop_s).toBeNull();
      expect(result.current.circuit.analysis.t_step_s).toBeNull();
    });

    it("falls back to 1000 Hz when entering AC mode with no AC sources", () => {
      const { result } = renderHook(() => useCircuitEditor());
      act(() => {
        result.current.placeComponent("RESISTOR", { x: 100, y: 100 });
        result.current.setAnalysisMode("ac");
      });
      expect(result.current.circuit.analysis.mode).toBe("ac");
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(1000);
    });

    it("preserves physical parameters when entering AC mode with conflicting AC sources", () => {
      const { result } = renderHook(() => useCircuitEditor());

      let vacId = "";
      let iacId = "";
      act(() => {
        vacId = result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
        iacId = result.current.placeComponent("AC_CURRENT_SOURCE", { x: 200, y: 100 });
      });

      // Set differing frequencies in DC mode
      act(() => {
        result.current.updateComponentParams(vacId, {
          value: 5,
          unit: "V",
          secondaryValue: 300,
          secondaryUnit: "Hz",
        });
        result.current.updateComponentParams(iacId, {
          value: 0.02,
          unit: "A",
          secondaryValue: 700,
          secondaryUnit: "Hz",
        });
      });

      // Enter AC mode
      act(() => {
        result.current.setAnalysisMode("ac");
      });

      const vac = result.current.circuit.components.find((c) => c.id === vacId);
      const iac = result.current.circuit.components.find((c) => c.id === iacId);
      // Frequencies must not be silently rewritten
      if (vac?.type === "ac_voltage_source") {
        expect(vac.parameters.frequency).toBe(300);
      }
      if (iac?.type === "ac_current_source") {
        expect(iac.parameters.frequency).toBe(700);
      }
      // Adopted first valid frequency (300)
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(300);
    });

    it("preserves existing valid analysis frequency when entering AC mode even if sources conflict", () => {
      const { result } = renderHook(() => useCircuitEditor());

      act(() => {
        result.current.setAnalysisMode("ac");
        result.current.setCommonAcFrequency(450);
      });
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(450);

      // Now place conflicting sources
      let vacId = "";
      let iacId = "";
      act(() => {
        vacId = result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
        iacId = result.current.placeComponent("AC_CURRENT_SOURCE", { x: 200, y: 100 });
      });
      act(() => {
        result.current.updateComponentParams(vacId, {
          value: 5,
          unit: "V",
          secondaryValue: 120,
          secondaryUnit: "Hz",
        });
        result.current.updateComponentParams(iacId, {
          value: 0.02,
          unit: "A",
          secondaryValue: 240,
          secondaryUnit: "Hz",
        });
      });

      // Switch to DC, then back to AC
      act(() => {
        result.current.setAnalysisMode("dc");
      });
      expect(result.current.circuit.analysis.ac_frequency_hz).toBeNull();

      act(() => {
        result.current.setAnalysisMode("ac");
      });
      // Existing was null in DC, so adopts first source (120)
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(120);

      // Manually set analysis frequency to 800
      act(() => {
        result.current.setAnalysisMode("ac");
      });
      // When re-entering AC while analysis frequency is already 120, it preserves 120
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(120);
    });

    it("clears AC frequency and transient parameters on DC mode transition", () => {
      const { result } = renderHook(() => useCircuitEditor());

      act(() => {
        result.current.setAnalysisMode("ac");
        result.current.setCommonAcFrequency(600);
      });
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(600);

      act(() => {
        result.current.setAnalysisMode("dc");
      });
      expect(result.current.circuit.analysis.mode).toBe("dc");
      expect(result.current.circuit.analysis.ac_frequency_hz).toBeNull();
      expect(result.current.circuit.analysis.t_stop_s).toBeNull();
      expect(result.current.circuit.analysis.t_step_s).toBeNull();
    });

    it("clears AC frequency on Transient mode transition without modifying transient grid", () => {
      const { result } = renderHook(() => useCircuitEditor());

      act(() => {
        result.current.setAnalysisMode("ac");
        result.current.setCommonAcFrequency(600);
      });

      act(() => {
        result.current.setAnalysisMode("transient");
      });
      expect(result.current.circuit.analysis.mode).toBe("transient");
      expect(result.current.circuit.analysis.ac_frequency_hz).toBeNull();
    });

    it("synchronizes analysis frequency when editing a sole AC source", () => {
      const { result } = renderHook(() => useCircuitEditor());

      let vacId = "";
      act(() => {
        result.current.setAnalysisMode("ac");
      });
      act(() => {
        vacId = result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
      });

      act(() => {
        result.current.updateComponentParams(vacId, {
          value: 12,
          unit: "V",
          secondaryValue: 400,
          secondaryUnit: "Hz",
        });
      });

      const vac = result.current.circuit.components.find((c) => c.id === vacId);
      if (vac?.type === "ac_voltage_source") {
        expect(vac.parameters.frequency).toBe(400);
      }
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(400);
    });

    it("does not mutate other AC sources when editing one of multiple sources", () => {
      const { result } = renderHook(() => useCircuitEditor());

      let vacId = "";
      let iacId = "";
      act(() => {
        result.current.setAnalysisMode("ac");
        vacId = result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
        iacId = result.current.placeComponent("AC_CURRENT_SOURCE", { x: 200, y: 100 });
      });

      // Edit vac to 1200 Hz
      act(() => {
        result.current.updateComponentParams(vacId, {
          value: 5,
          unit: "V",
          secondaryValue: 1200,
          secondaryUnit: "Hz",
        });
      });

      const vac = result.current.circuit.components.find((c) => c.id === vacId);
      const iac = result.current.circuit.components.find((c) => c.id === iacId);
      if (vac?.type === "ac_voltage_source") {
        expect(vac.parameters.frequency).toBe(1200);
      }
      // iac must remain untouched at 1000
      if (iac?.type === "ac_current_source") {
        expect(iac.parameters.frequency).toBe(1000);
      }

      // Now edit vac back to 1000 Hz -> all sources match again, so analysis synchronizes
      act(() => {
        result.current.updateComponentParams(vacId, {
          value: 5,
          unit: "V",
          secondaryValue: 1000,
          secondaryUnit: "Hz",
        });
      });
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(1000);
    });

    it("atomically updates common frequency and all AC sources in one commit with single undo/redo", () => {
      const { result } = renderHook(() => useCircuitEditor());

      let vacId = "";
      let iacId = "";
      act(() => {
        result.current.setAnalysisMode("ac");
        vacId = result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
        iacId = result.current.placeComponent("AC_CURRENT_SOURCE", { x: 200, y: 100 });
      });

      // Individually set different frequencies
      act(() => {
        result.current.updateComponentParams(vacId, {
          value: 5,
          unit: "V",
          secondaryValue: 200,
          secondaryUnit: "Hz",
        });
        result.current.updateComponentParams(iacId, {
          value: 0.01,
          unit: "A",
          secondaryValue: 300,
          secondaryUnit: "Hz",
        });
      });

      // Now perform atomic setCommonAcFrequency(1500)
      act(() => {
        result.current.setCommonAcFrequency(1500);
      });

      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(1500);
      const vac1500 = result.current.circuit.components.find((c) => c.id === vacId);
      const iac1500 = result.current.circuit.components.find((c) => c.id === iacId);
      if (vac1500?.type === "ac_voltage_source") {
        expect(vac1500.parameters.frequency).toBe(1500);
      }
      if (iac1500?.type === "ac_current_source") {
        expect(iac1500.parameters.frequency).toBe(1500);
      }

      // Exactly ONE undo restores the previous state
      act(() => {
        result.current.undo();
      });

      const vacUndone = result.current.circuit.components.find((c) => c.id === vacId);
      const iacUndone = result.current.circuit.components.find((c) => c.id === iacId);
      if (vacUndone?.type === "ac_voltage_source") {
        expect(vacUndone.parameters.frequency).toBe(200);
      }
      if (iacUndone?.type === "ac_current_source") {
        expect(iacUndone.parameters.frequency).toBe(300);
      }

      // Redo restores synchronized 1500 Hz
      act(() => {
        result.current.redo();
      });
      expect(result.current.circuit.analysis.ac_frequency_hz).toBe(1500);
      const vacRedone = result.current.circuit.components.find((c) => c.id === vacId);
      const iacRedone = result.current.circuit.components.find((c) => c.id === iacId);
      if (vacRedone?.type === "ac_voltage_source") {
        expect(vacRedone.parameters.frequency).toBe(1500);
      }
      if (iacRedone?.type === "ac_current_source") {
        expect(iacRedone.parameters.frequency).toBe(1500);
      }
    });
  });

  describe("Task 14D Phase 2: Editor State & Configuration Lifecycle", () => {
    it("initializes with selectedAnalysisMode = auto and derives effectiveMode from classifier", () => {
      const { result } = renderHook(() => useCircuitEditor());
      expect(result.current.selectedAnalysisMode).toBe("auto");
      expect(result.current.detectedMode).toBe("passive_zero");
      expect(result.current.recommendedMode).toBe("dc");
      expect(result.current.effectiveMode).toBe("dc");

      // Place single AC source: classifier changes recommendation to AC, effectiveMode updates to AC
      act(() => {
        result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
      });
      expect(result.current.selectedAnalysisMode).toBe("auto");
      expect(result.current.detectedMode).toBe("ac");
      expect(result.current.recommendedMode).toBe("ac");
      expect(result.current.effectiveMode).toBe("ac");

      // Place DC source: circuit becomes mixed, classifier recommends transient, effectiveMode updates to transient
      act(() => {
        result.current.placeComponent("DC_VOLTAGE_SOURCE", { x: 200, y: 100 });
      });
      expect(result.current.selectedAnalysisMode).toBe("auto");
      expect(result.current.detectedMode).toBe("mixed");
      expect(result.current.recommendedMode).toBe("transient");
      expect(result.current.effectiveMode).toBe("transient");
    });

    it("locks to manual mode and persists across canvas additions, deletions, and edits", () => {
      const { result } = renderHook(() => useCircuitEditor());
      act(() => {
        result.current.setAnalysisMode("dc");
      });
      expect(result.current.selectedAnalysisMode).toBe("dc");
      expect(result.current.effectiveMode).toBe("dc");

      // Add AC source while locked in manual DC
      act(() => {
        result.current.placeComponent("AC_VOLTAGE_SOURCE", { x: 100, y: 100 });
      });
      // Detected is mixed/ac, but manual override persists
      expect(result.current.selectedAnalysisMode).toBe("dc");
      expect(result.current.effectiveMode).toBe("dc");

      // Reset to Auto
      act(() => {
        result.current.resetToAutoMode();
      });
      expect(result.current.selectedAnalysisMode).toBe("auto");
      expect(result.current.effectiveMode).toBe("ac");
    });

    it("preserves selectedAnalysisMode across document undo/redo operations", () => {
      const { result } = renderHook(() => useCircuitEditor());
      act(() => {
        result.current.placeComponent("RESISTOR", { x: 100, y: 100 });
      });
      act(() => {
        result.current.setAnalysisMode("transient");
      });
      expect(result.current.selectedAnalysisMode).toBe("transient");

      // Undo component placement
      act(() => {
        result.current.undo();
      });
      // UI state must NOT be reverted by document undo
      expect(result.current.selectedAnalysisMode).toBe("transient");

      // Redo
      act(() => {
        result.current.redo();
      });
      expect(result.current.selectedAnalysisMode).toBe("transient");
    });

    it("preserves valid transient configuration across mode transitions and supports undo/redo", () => {
      const { result } = renderHook(() => useCircuitEditor());

      // Enter transient mode; generates baseline settings
      act(() => {
        result.current.setAnalysisMode("transient");
      });
      expect(result.current.circuit.analysis.t_stop_s).toBe(0.01);
      expect(result.current.circuit.analysis.t_step_s).toBe(0.0001);

      // User manually customizes grid
      act(() => {
        result.current.setTransientTimeGrid(0.05, 0.0005);
      });
      expect(result.current.circuit.analysis.t_stop_s).toBe(0.05);
      expect(result.current.circuit.analysis.t_step_s).toBe(0.0005);

      // Switch to DC: custom transient grid is preserved, not destroyed
      act(() => {
        result.current.setAnalysisMode("dc");
      });
      expect(result.current.circuit.analysis.mode).toBe("dc");
      expect(result.current.circuit.analysis.t_stop_s).toBe(0.05);
      expect(result.current.circuit.analysis.t_step_s).toBe(0.0005);

      // Switch back to Transient: previous custom values remain intact
      act(() => {
        result.current.setAnalysisMode("transient");
      });
      expect(result.current.circuit.analysis.t_stop_s).toBe(0.05);
      expect(result.current.circuit.analysis.t_step_s).toBe(0.0005);

      // Explicit Reset to Recommended Grid
      act(() => {
        result.current.resetTransientTimeGrid();
      });
      expect(result.current.circuit.analysis.t_stop_s).toBe(0.01);
      expect(result.current.circuit.analysis.t_step_s).toBe(0.0001);

      // Undo restores custom grid
      act(() => {
        result.current.undo();
      });
      expect(result.current.circuit.analysis.t_stop_s).toBe(0.05);
      expect(result.current.circuit.analysis.t_step_s).toBe(0.0005);
    });

    it("snaps non-integer transient grid to nearest valid integer step ratio", () => {
      const { result } = renderHook(() => useCircuitEditor());
      // Set non-integer ratio: 10.0 / 3.0 = 3.33333333 steps
      act(() => {
        result.current.setTransientTimeGrid(10.0, 3.0);
      });
      expect(result.current.circuit.analysis.t_stop_s).toBe(10.0);
      expect(result.current.circuit.analysis.t_step_s).toBe(3.0);

      act(() => {
        result.current.snapTransientTimeGridToIntegerStep();
      });
      // 10 / 3 round is 3 steps -> 10 / 3 = 3.3333333333333335
      expect(result.current.circuit.analysis.t_stop_s).toBe(10.0);
      const snapped = result.current.circuit.analysis.t_step_s!;
      expect(10.0 / snapped).toBeCloseTo(3, 10);
    });
  });
});
