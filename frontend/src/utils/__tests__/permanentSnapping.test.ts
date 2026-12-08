import { describe, expect, it } from "vitest";
import {
  snapComponentCenterForTerminals,
  snapToGrid,
  getTerminalPositions,
} from "../circuitAdapter";
import { SCHEMATIC_GRID_SIZE } from "../canvasGeometry";
import type { ComponentType } from "../../types/workspace";

const ALL_COMPONENTS: ComponentType[] = [
  "RESISTOR",
  "CAPACITOR",
  "INDUCTOR",
  "DC_VOLTAGE_SOURCE",
  "AC_VOLTAGE_SOURCE",
  "DC_CURRENT_SOURCE",
  "AC_CURRENT_SOURCE",
  "GROUND",
];

const ROTATION_ANGLES = [0, 90, 180, 270];

describe("Permanent Snapping Verification (No Toggle Required)", () => {
  it("unconditionally aligns terminals on component drop across all types and rotation angles", () => {
    const dropLocations = [
      { x: 123.4, y: 456.7 },
      { x: 0.1, y: 0.9 },
      { x: -33.7, y: 88.2 },
      { x: 500, y: 700 },
    ];

    for (const loc of dropLocations) {
      for (const compType of ALL_COMPONENTS) {
        for (const angle of ROTATION_ANGLES) {
          const snappedCenter = snapComponentCenterForTerminals(
            compType.toLowerCase() as any,
            loc,
            angle,
            SCHEMATIC_GRID_SIZE,
          );
          const terminals = getTerminalPositions(
            compType.toLowerCase() as any,
            snappedCenter,
            angle,
          );

          expect(terminals.length).toBeGreaterThan(0);
          for (const term of terminals) {
            // Every terminal must be an exact multiple of SCHEMATIC_GRID_SIZE (20), accounting for floating-point precision
            const remX = Math.abs(term.x % SCHEMATIC_GRID_SIZE);
            const remY = Math.abs(term.y % SCHEMATIC_GRID_SIZE);
            expect(remX < 1e-9 || Math.abs(remX - SCHEMATIC_GRID_SIZE) < 1e-9).toBe(true);
            expect(remY < 1e-9 || Math.abs(remY - SCHEMATIC_GRID_SIZE) < 1e-9).toBe(true);
          }
        }
      }
    }
  });

  it("unconditionally snaps junction points to the 20-unit grid", () => {
    const rawJunctionPositions = [
      { x: 14.2, y: 28.9 },
      { x: 39.8, y: 60.1 },
      { x: -19.5, y: -41.2 },
      { x: 101, y: 99 },
    ];

    for (const pos of rawJunctionPositions) {
      const snapped = snapToGrid(pos, SCHEMATIC_GRID_SIZE);
      expect(Math.abs(snapped.x % SCHEMATIC_GRID_SIZE)).toBe(0);
      expect(Math.abs(snapped.y % SCHEMATIC_GRID_SIZE)).toBe(0);
    }
  });

  it("verifies wire endpoints match terminal positions exactly on snap", () => {
    // Component placed at snapped center
    const compCenter = snapComponentCenterForTerminals("resistor", { x: 55, y: 95 }, 0, SCHEMATIC_GRID_SIZE);
    const terminals = getTerminalPositions("resistor", compCenter, 0);

    expect(terminals).toHaveLength(2);
    // Wire connection point to terminal 1
    const wireStart = snapToGrid(terminals[0], SCHEMATIC_GRID_SIZE);
    expect(wireStart).toEqual(terminals[0]);

    // Wire connection point to terminal 2
    const wireEnd = snapToGrid(terminals[1], SCHEMATIC_GRID_SIZE);
    expect(wireEnd).toEqual(terminals[1]);
  });
});
