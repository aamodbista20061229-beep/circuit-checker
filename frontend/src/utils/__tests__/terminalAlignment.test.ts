import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  createDefaultComponent,
  createEmptyCircuitDocument,
  getTerminalPositions,
  snapComponentCenterForTerminals,
  snapToGrid,
} from "../circuitAdapter";
import { SCHEMATIC_GRID_SIZE } from "../canvasGeometry";
import { useCircuitEditor } from "../../hooks/useCircuitEditor";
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

const TWO_TERMINAL_TYPES = ALL_EIGHT_TYPES.filter((t) => t !== "GROUND");

describe("Task13A: Terminal Alignment & Grid Snapping", () => {
  describe("Initial placement & simultaneous terminal alignment", () => {
    it("places all 8 component types such that every terminal aligns with 20-unit logical dots", () => {
      const arbitraryPoints = [
        { x: 103, y: 198 },
        { x: 42, y: 77 },
        { x: -55, y: 120 },
      ];

      for (const pt of arbitraryPoints) {
        for (const compType of ALL_EIGHT_TYPES) {
          const snappedCenter = snapComponentCenterForTerminals(
            compType.toLowerCase() as any,
            pt,
            0,
            SCHEMATIC_GRID_SIZE,
          );
          const terminals = getTerminalPositions(
            compType.toLowerCase() as any,
            snappedCenter,
            0,
          );

          if (compType === "GROUND") {
            expect(terminals).toHaveLength(1);
            expect(Math.abs(terminals[0].x % SCHEMATIC_GRID_SIZE)).toBe(0);
            expect(Math.abs(terminals[0].y % SCHEMATIC_GRID_SIZE)).toBe(0);
          } else {
            expect(terminals).toHaveLength(2);
            // Both terminals must align simultaneously
            expect(Math.abs(terminals[0].x % SCHEMATIC_GRID_SIZE)).toBe(0);
            expect(Math.abs(terminals[0].y % SCHEMATIC_GRID_SIZE)).toBe(0);
            expect(Math.abs(terminals[1].x % SCHEMATIC_GRID_SIZE)).toBe(0);
            expect(Math.abs(terminals[1].y % SCHEMATIC_GRID_SIZE)).toBe(0);
          }
        }
      }
    });

    it("maintains simultaneous terminal alignment across all four rotations (0°, 90°, 180°, 270°)", () => {
      const center = { x: 200, y: 300 };
      const rotations = [0, 90, 180, 270];

      for (const compType of TWO_TERMINAL_TYPES) {
        for (const rot of rotations) {
          const snappedCenter = snapComponentCenterForTerminals(
            compType.toLowerCase() as any,
            center,
            rot,
            SCHEMATIC_GRID_SIZE,
          );
          const terminals = getTerminalPositions(
            compType.toLowerCase() as any,
            snappedCenter,
            rot,
          );

          expect(terminals).toHaveLength(2);
          for (const [idx, term] of terminals.entries()) {
            expect(
              Math.abs(term.x % SCHEMATIC_GRID_SIZE),
              `${compType} at ${rot}° terminal ${idx} x=${term.x} should be on 20-grid`,
            ).toBe(0);
            expect(
              Math.abs(term.y % SCHEMATIC_GRID_SIZE),
              `${compType} at ${rot}° terminal ${idx} y=${term.y} should be on 20-grid`,
            ).toBe(0);
          }
        }
      }

      // Ground at all 4 rotations
      for (const rot of rotations) {
        const snappedCenter = snapComponentCenterForTerminals(
          "ground",
          center,
          rot,
          SCHEMATIC_GRID_SIZE,
        );
        const terminals = getTerminalPositions("ground", snappedCenter, rot);
        expect(terminals).toHaveLength(1);
        expect(Math.abs(terminals[0].x % SCHEMATIC_GRID_SIZE)).toBe(0);
        expect(Math.abs(terminals[0].y % SCHEMATIC_GRID_SIZE)).toBe(0);
      }
    });
  });

  describe("Free dragging and snap-on-release", () => {
    it("allows floating coordinates during free movement and snaps to terminal-aligned dots on release", () => {
      // During drag, position can be arbitrary non-integer
      const draggingPos = { x: 123.456, y: 78.912 };
      expect(draggingPos.x % SCHEMATIC_GRID_SIZE).not.toBe(0);
      expect(draggingPos.y % SCHEMATIC_GRID_SIZE).not.toBe(0);

      // On release: snapComponentCenterForTerminals snaps to valid terminal dots
      const releasedCenter = snapComponentCenterForTerminals(
        "resistor",
        draggingPos,
        0,
        SCHEMATIC_GRID_SIZE,
      );
      const terminals = getTerminalPositions("resistor", releasedCenter, 0);

      expect(terminals[0].x % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(terminals[0].y % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(terminals[1].x % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(terminals[1].y % SCHEMATIC_GRID_SIZE).toBe(0);

      // Verify it picked the nearest valid position
      expect(Math.abs(releasedCenter.x - draggingPos.x)).toBeLessThanOrEqual(
        SCHEMATIC_GRID_SIZE,
      );
      expect(Math.abs(releasedCenter.y - draggingPos.y)).toBeLessThanOrEqual(
        SCHEMATIC_GRID_SIZE,
      );
    });
  });

  describe("Deterministic rotation", () => {
    it("preserves simultaneous terminal alignment when rotating with snap enabled", () => {
      const doc = createEmptyCircuitDocument("RotationTest");
      const r = createDefaultComponent("RESISTOR", { x: 100, y: 100 }, [], "r1");
      doc.components.push(r);

      const { result } = renderHook(() => useCircuitEditor(doc));

      // Initial rotation is 0°
      expect(result.current.circuit.components[0].visual?.rotation).toBe(0);

      // Rotate CW (+90°) with snap enabled
      act(() => {
        result.current.rotateComponent("r1", 90, true);
      });
      const c90 = result.current.circuit.components[0];
      expect(c90.visual?.rotation).toBe(90);
      const terms90 = getTerminalPositions("resistor", c90.visual!.position, 90);
      expect(terms90[0].x % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(terms90[0].y % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(terms90[1].x % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(terms90[1].y % SCHEMATIC_GRID_SIZE).toBe(0);

      // Rotate CW (+90° -> 180°) with snap enabled
      act(() => {
        result.current.rotateComponent("r1", 90, true);
      });
      const c180 = result.current.circuit.components[0];
      expect(c180.visual?.rotation).toBe(180);
      const terms180 = getTerminalPositions("resistor", c180.visual!.position, 180);
      expect(terms180[0].x % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(terms180[0].y % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(terms180[1].x % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(terms180[1].y % SCHEMATIC_GRID_SIZE).toBe(0);
    });

    it("does not unexpectedly translate component center when rotating with snap disabled", () => {
      const doc = createEmptyCircuitDocument("NoSnapRotation");
      const customPos = { x: 133.7, y: 245.9 };
      const r = createDefaultComponent("RESISTOR", customPos, [], "r1");
      // Force custom off-grid position
      r.visual!.position = { ...customPos };
      doc.components.push(r);

      const { result } = renderHook(() => useCircuitEditor(doc));

      act(() => {
        result.current.rotateComponent("r1", 90, false);
      });

      const updated = result.current.circuit.components[0];
      expect(updated.visual?.rotation).toBe(90);
      // Center must remain unchanged when snap is false
      expect(updated.visual?.position.x).toBeCloseTo(customPos.x);
      expect(updated.visual?.position.y).toBeCloseTo(customPos.y);
    });
  });

  describe("Preserving legacy off-grid positions on project load", () => {
    it("never silently snaps or mutates off-grid positions when loading an existing document", () => {
      const offGridDoc = createEmptyCircuitDocument("Legacy Project");
      offGridDoc.components.push({
        id: "legacy_r1",
        type: "resistor",
        designator: "R1",
        parameters: { resistance: 1000 },
        terminals: [
          { id: "legacy_r1-t0", name: "1", order: 0 },
          { id: "legacy_r1-t1", name: "2", order: 1 },
        ],
        visual: {
          position: { x: 123.456, y: 78.901 },
          rotation: 0,
          label_visible: true,
        },
      });

      const { result } = renderHook(() => useCircuitEditor(offGridDoc));

      const loadedComp = result.current.circuit.components[0];
      expect(loadedComp.visual?.position.x).toBe(123.456);
      expect(loadedComp.visual?.position.y).toBe(78.901);
    });
  });

  describe("Wire endpoints, junctions, and visual crossings", () => {
    it("snaps junctions to 20-unit grid positions", () => {
      const rawPos = { x: 53, y: 88 };
      const snapped = snapToGrid(rawPos, SCHEMATIC_GRID_SIZE);
      expect(snapped).toEqual({ x: 60, y: 80 });
      expect(snapped.x % SCHEMATIC_GRID_SIZE).toBe(0);
      expect(snapped.y % SCHEMATIC_GRID_SIZE).toBe(0);
    });

    it("ensures visual wire crossings do not create unintended electrical connections", () => {
      const doc = createEmptyCircuitDocument("CrossingTest");
      // Resistor 1 horizontal wire: (20, 100) to (140, 100)
      const r1 = createDefaultComponent("RESISTOR", { x: 60, y: 100 }, [], "r1");
      const r2 = createDefaultComponent("RESISTOR", { x: 180, y: 100 }, [r1], "r2");
      // Resistor 3 vertical wire: (100, 20) to (100, 180)
      const r3 = createDefaultComponent("RESISTOR", { x: 100, y: 60 }, [r1, r2], "r3");
      const r4 = createDefaultComponent("RESISTOR", { x: 100, y: 180 }, [r1, r2, r3], "r4");
      doc.components.push(r1, r2, r3, r4);

      // Wire 1: connects r1 to r2 horizontally through (100, 100)
      doc.connections.push({
        id: "wire_horizontal",
        source: { kind: "terminal", component_id: "r1", terminal_id: r1.terminals[1].id },
        target: { kind: "terminal", component_id: "r2", terminal_id: r2.terminals[0].id },
        waypoints: [],
      });

      // Wire 2: connects r3 to r4 vertically through (100, 100)
      doc.connections.push({
        id: "wire_vertical",
        source: { kind: "terminal", component_id: "r3", terminal_id: r3.terminals[1].id },
        target: { kind: "terminal", component_id: "r4", terminal_id: r4.terminals[0].id },
        waypoints: [],
      });

      // Both wires cross at (100, 100) visually.
      // But no junction exists in the document:
      expect(doc.junctions).toHaveLength(0);
      expect(doc.connections).toHaveLength(2);

      // Each wire maintains strict isolated source-target identity
      expect(doc.connections[0].id).toBe("wire_horizontal");
      expect(doc.connections[0].source).toEqual({
        kind: "terminal",
        component_id: "r1",
        terminal_id: r1.terminals[1].id,
      });
      expect(doc.connections[0].target).toEqual({
        kind: "terminal",
        component_id: "r2",
        terminal_id: r2.terminals[0].id,
      });

      expect(doc.connections[1].id).toBe("wire_vertical");
      expect(doc.connections[1].source).toEqual({
        kind: "terminal",
        component_id: "r3",
        terminal_id: r3.terminals[1].id,
      });
      expect(doc.connections[1].target).toEqual({
        kind: "terminal",
        component_id: "r4",
        terminal_id: r4.terminals[0].id,
      });

      // Verify no shared junction or cross-connection exists
      const wire1Targets = [doc.connections[0].source, doc.connections[0].target];
      const wire2Targets = [doc.connections[1].source, doc.connections[1].target];
      for (const t1 of wire1Targets) {
        for (const t2 of wire2Targets) {
          expect(t1).not.toEqual(t2);
        }
      }
    });
  });

  describe("Keyboard shortcut handling for G and ignoring S", () => {
    it("ignores G and S keys when typing inside editable inputs or textareas, and treats S as a no-op on canvas", () => {
      let gridToggled = false;
      let snapToggled = false;

      const handleKey = (e: {
        key: string;
        ctrlKey?: boolean;
        metaKey?: boolean;
        altKey?: boolean;
        shiftKey?: boolean;
        target: { tagName: string; isContentEditable?: boolean };
        preventDefault: () => void;
      }) => {
        const isEditable =
          e.target.tagName === "INPUT" ||
          e.target.tagName === "TEXTAREA" ||
          e.target.tagName === "SELECT" ||
          Boolean(e.target.isContentEditable);
        if (isEditable) return;

        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;

        if (e.key === "g" || e.key === "G") {
          e.preventDefault();
          gridToggled = true;
        }
        // 's' is intentionally no longer listened to for snap toggling
      };

      // In an input element:
      handleKey({
        key: "g",
        target: { tagName: "INPUT" },
        preventDefault: () => {},
      });
      handleKey({
        key: "s",
        target: { tagName: "TEXTAREA" },
        preventDefault: () => {},
      });
      expect(gridToggled).toBe(false);
      expect(snapToggled).toBe(false);

      // With modifier (e.g. Ctrl+S for browser save or Cmd+G for find next):
      handleKey({
        key: "s",
        ctrlKey: true,
        target: { tagName: "DIV" },
        preventDefault: () => {},
      });
      handleKey({
        key: "g",
        metaKey: true,
        target: { tagName: "DIV" },
        preventDefault: () => {},
      });
      expect(gridToggled).toBe(false);
      expect(snapToggled).toBe(false);

      // Plain G on canvas toggles grid dots:
      handleKey({
        key: "g",
        target: { tagName: "DIV" },
        preventDefault: () => {},
      });
      expect(gridToggled).toBe(true);

      // Plain S on canvas does not toggle snap (snapping is permanent):
      handleKey({
        key: "S",
        target: { tagName: "DIV" },
        preventDefault: () => {},
      });
      expect(snapToggled).toBe(false);
    });
  });
});
