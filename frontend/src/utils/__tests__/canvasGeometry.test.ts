import { describe, expect, it } from "vitest";
import {
  clampMenuPosition,
  closestPointOnPolyline,
  closestPointOnSvgPath,
  flowToScreen,
  rotatePoint2D,
  screenToFlow,
} from "../canvasGeometry";

describe("canvasGeometry", () => {
  it("converts screen coordinates to flow coordinates under pan and zoom", () => {
    const pane = { left: 12, top: 8 };
    const viewport = { x: -40, y: 30, zoom: 1.5 };
    const screen = { x: 112, y: 108 };

    const flow = screenToFlow(screen, pane, viewport);

    expect(flow.x).toBeCloseTo((112 - 12 + 40) / 1.5);
    expect(flow.y).toBeCloseTo((108 - 8 - 30) / 1.5);
  });

  it("round-trips flow coordinates back to screen coordinates", () => {
    const pane = { left: 24, top: 40 };
    const viewport = { x: 75, y: -20, zoom: 0.75 };
    const flow = { x: 180, y: 260 };

    const screen = flowToScreen(flow, pane, viewport);
    const roundTripped = screenToFlow(screen, pane, viewport);

    expect(roundTripped.x).toBeCloseTo(flow.x);
    expect(roundTripped.y).toBeCloseTo(flow.y);
  });

  it("treats a missing or zero zoom as identity scale", () => {
    const pane = { left: 0, top: 0 };
    const flow = screenToFlow(
      { x: 30, y: 40 },
      pane,
      { x: 0, y: 0, zoom: 0 },
    );

    expect(flow).toEqual({ x: 30, y: 40 });
  });

  it("rotates terminal offsets clockwise in screen space", () => {
    const offsets = [
      { x: -40, y: 0 },
      { x: 40, y: 0 },
    ];

    const expectPoint = (rotation: number, x: number, y: number) => {
      const point = rotatePoint2D(offsets[0], rotation);
      expect(point.x).toBeCloseTo(x);
      expect(point.y).toBeCloseTo(y);
    };

    expectPoint(0, -40, 0);
    expectPoint(90, 0, -40);
    expectPoint(180, 40, 0);
    expectPoint(270, 0, 40);
    expectPoint(-90, 0, 40);
  });

  it("clamps a context menu inside the viewport with a margin", () => {
    const position = clampMenuPosition(790, 590, 200, 150, 800, 600, 8);

    expect(position).toEqual({ x: 592, y: 442 });
  });

  it("keeps a menu at the requested position when it already fits", () => {
    const position = clampMenuPosition(40, 50, 200, 150, 800, 600, 8);

    expect(position).toEqual({ x: 40, y: 50 });
  });

  it("projects a point onto the nearest polyline segment", () => {
    const projected = closestPointOnPolyline({ x: 45, y: 32 }, [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);

    expect(projected).toEqual({ x: 45, y: 0 });
  });

  it("projects a flow point onto the rendered SVG edge path", () => {
    const path = {
      getTotalLength: () => 100,
      getPointAtLength: (length: number) => ({ x: length, y: 0 }),
    } as unknown as Pick<SVGPathElement, "getTotalLength" | "getPointAtLength">;

    const projected = closestPointOnSvgPath(path, { x: 30, y: 20 }, 100);

    expect(projected.x).toBeCloseTo(30);
    expect(projected.y).toBeCloseTo(0);
  });

  it("falls back to the pointer when the path has no measurable length", () => {
    const path = {
      getTotalLength: () => 0,
      getPointAtLength: () => ({ x: 0, y: 0 }),
    } as unknown as Pick<SVGPathElement, "getTotalLength" | "getPointAtLength">;

    expect(closestPointOnSvgPath(path, { x: 20, y: 30 })).toEqual({
      x: 20,
      y: 30,
    });
  });
});
