import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import {
  SYMBOL_GEOMETRY,
  SchematicSymbol,
} from "../../components/symbols/SchematicSymbols";
import {
  getComponentDimensions,
  getTerminalOffsets,
  toBackendType,
} from "../circuitAdapter";
import type { Position } from "../../types/circuit";
import { rotatePoint2D } from "../canvasGeometry";
import type { ComponentType } from "../../types/workspace";

const ALL_NINE_TYPES: ComponentType[] = [
  "RESISTOR",
  "CAPACITOR",
  "INDUCTOR",
  "DC_VOLTAGE_SOURCE",
  "AC_VOLTAGE_SOURCE",
  "DC_CURRENT_SOURCE",
  "AC_CURRENT_SOURCE",
  "GROUND",
  "SWITCH",
];

describe("schematic symbol geometry", () => {  it("authors every symbol in its exact node pixel space", () => {
    expect(Object.keys(SYMBOL_GEOMETRY).sort()).toEqual([...ALL_NINE_TYPES].sort());

    for (const type of ALL_NINE_TYPES) {
      const geometry = SYMBOL_GEOMETRY[type];
      const dimensions = getComponentDimensions(toBackendType(type));

      expect(geometry.viewBoxWidth).toBe(dimensions.width);
      expect(geometry.viewBoxHeight).toBe(dimensions.height);

      for (const lead of geometry.leads) {
        expect(lead.x).toBeGreaterThanOrEqual(0);
        expect(lead.x).toBeLessThanOrEqual(geometry.viewBoxWidth);
        expect(lead.y).toBeGreaterThanOrEqual(0);
        expect(lead.y).toBeLessThanOrEqual(geometry.viewBoxHeight);
      }
    }
  });

  it("places lead tips exactly on the terminal offsets at every rotation", () => {
    for (const type of ALL_NINE_TYPES) {
      const geometry = SYMBOL_GEOMETRY[type];
      const center: Position = {
        x: geometry.viewBoxWidth / 2,
        y: geometry.viewBoxHeight / 2,
      };
      const baseOffsets = geometry.leads.map((lead) => ({
        x: lead.x - center.x,
        y: lead.y - center.y,
      }));

      for (const rotation of [0, 90, 180, 270]) {
        const expected = baseOffsets.map((offset) =>
          rotatePoint2D(offset, rotation),
        );
        expect(getTerminalOffsets(toBackendType(type), rotation)).toEqual(expected);
      }
    }
  });

  it("renders two-terminal symbols at 80x40 and ground at 40x40 with visible overflow", () => {
    for (const type of ALL_NINE_TYPES) {
      const { container, unmount } = render(<SchematicSymbol type={type} />);
      const svg = container.querySelector("svg");
      const geometry = SYMBOL_GEOMETRY[type];

      expect(svg).not.toBeNull();
      expect(svg?.getAttribute("viewBox")).toBe(
        `0 0 ${geometry.viewBoxWidth} ${geometry.viewBoxHeight}`,
      );
      expect(svg?.getAttribute("overflow")).toBe("visible");

      unmount();
    }
  });

  it("renders the visible symbol strokes in the supplied theme colour", () => {
    const { container } = render(
      <SchematicSymbol type="RESISTOR" strokeColor="#00C2B2" />,
    );
    const svg = container.querySelector("svg");

    expect(svg?.getAttribute("stroke")).toBe("#00C2B2");
    expect(svg?.querySelectorAll("line, polyline, path").length).toBeGreaterThan(0);
  });
});
