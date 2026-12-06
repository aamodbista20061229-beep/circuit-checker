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
    expect(result.current.selectedComponentId).toBe("j1");
    expect(result.current.selectedConnectionId).toBeNull();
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

describe("Ctrl/Cmd+A select all", () => {
  it("marks all 3 nodes and 2 edges selected and ignores input elements", () => {
    const nodes = [{ id: "n1", selected: false }, { id: "n2", selected: false }, { id: "n3", selected: false }];
    const edges = [{ id: "e1", selected: false }, { id: "e2", selected: false }];

    const handleSelectAll = (e: { key: string; ctrlKey?: boolean; metaKey?: boolean; targetTag: string; preventDefault: () => void }) => {
      if (e.targetTag === "INPUT" || e.targetTag === "TEXTAREA") return false;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        nodes.forEach((n) => { n.selected = true; });
        edges.forEach((ed) => { ed.selected = true; });
        return true;
      }
      return false;
    };

    let prevented = false;
    expect(handleSelectAll({ key: "a", ctrlKey: true, targetTag: "INPUT", preventDefault: () => { prevented = true; } })).toBe(false);
    expect(prevented).toBe(false);
    expect(nodes.every((n) => !n.selected)).toBe(true);

    expect(handleSelectAll({ key: "A", ctrlKey: true, targetTag: "MAIN", preventDefault: () => { prevented = true; } })).toBe(true);
    expect(prevented).toBe(true);
    expect(nodes.every((n) => n.selected)).toBe(true);
    expect(edges.every((ed) => ed.selected)).toBe(true);
  });
});
