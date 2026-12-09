import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  applyDisplayParamsToComponent,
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
});
