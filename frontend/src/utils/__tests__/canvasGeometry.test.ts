import { describe, expect, it } from "vitest";
import {
  clampMenuPosition,
  closestPointOnPolyline,
  closestPointOnSvgPath,
  flowToScreen,
  rotatePoint2D,
  screenToFlow,
  calculateDotPattern,
  getDotVisibilityAndRadius,
  SCHEMATIC_GRID_SIZE,
  SCHEMATIC_MAJOR_GRID,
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

  describe("calculateDotPattern", () => {
    it("computes pattern spacing proportional to zoom", () => {
      const pattern1 = calculateDotPattern({ x: 0, y: 0, zoom: 1.0 }, SCHEMATIC_GRID_SIZE);
      expect(pattern1.spacing).toBe(20);
      expect(pattern1.dotCenterX).toBe(10);
      expect(pattern1.dotCenterY).toBe(10);

      const pattern2 = calculateDotPattern({ x: 50, y: -30, zoom: 1.5 }, SCHEMATIC_GRID_SIZE);
      expect(pattern2.spacing).toBe(30);
      expect(pattern2.dotCenterX).toBe(15);
      expect(pattern2.dotCenterY).toBe(15);
    });

    it("ensures logical grid positions land exactly on dot centers in screen space", () => {
      const testCases = [
        { viewport: { x: 0, y: 0, zoom: 1.0 }, logical: { x: 60, y: 100 } },
        { viewport: { x: 17, y: -23, zoom: 1.0 }, logical: { x: -40, y: 80 } },
        { viewport: { x: 125.75, y: -84.2, zoom: 1.5 }, logical: { x: 120, y: 200 } },
        { viewport: { x: -350, y: 480, zoom: 0.65 }, logical: { x: 400, y: -600 } },
      ];

      for (const { viewport, logical } of testCases) {
        const pattern = calculateDotPattern(viewport, SCHEMATIC_GRID_SIZE);
        const screenX = logical.x * viewport.zoom + viewport.x;
        const screenY = logical.y * viewport.zoom + viewport.y;

        // In SVG userSpaceOnUse with pattern x=originX, y=originY:
        // Relative coordinate inside pattern tile is ((screen - origin) % spacing)
        const modulo = (v: number, m: number) => ((v % m) + m) % m;
        const tileOffsetScreenX = modulo(screenX - pattern.originX, pattern.spacing);
        const tileOffsetScreenY = modulo(screenY - pattern.originY, pattern.spacing);

        expect(tileOffsetScreenX).toBeCloseTo(pattern.dotCenterX, 5);
        expect(tileOffsetScreenY).toBeCloseTo(pattern.dotCenterY, 5);
      }
    });

    it("works identically for major grid (100 units)", () => {
      const viewport = { x: -55, y: 130, zoom: 1.25 };
      const pattern = calculateDotPattern(viewport, SCHEMATIC_MAJOR_GRID);
      expect(pattern.spacing).toBe(125);

      const screenX = 300 * viewport.zoom + viewport.x; // 300 is a multiple of 100
      const modulo = (v: number, m: number) => ((v % m) + m) % m;
      const tileOffsetX = modulo(screenX - pattern.originX, pattern.spacing);
      expect(tileOffsetX).toBeCloseTo(pattern.dotCenterX, 5);
    });
  });

  describe("getDotVisibilityAndRadius", () => {
    it("renders minor dots fully visible at zoom >= 0.75", () => {
      const at100 = getDotVisibilityAndRadius(1.0);
      expect(at100.showMinor).toBe(true);
      expect(at100.minorOpacity).toBe(1);
      expect(at100.showMajor).toBe(true);

      const at75 = getDotVisibilityAndRadius(0.75);
      expect(at75.showMinor).toBe(true);
      expect(at75.minorOpacity).toBe(1);
    });

    it("fades minor dots linearly between zoom 0.75 and 0.40", () => {
      const mid = getDotVisibilityAndRadius((0.75 + 0.40) / 2);
      expect(mid.showMinor).toBe(true);
      expect(mid.minorOpacity).toBeCloseTo(0.5, 2);
    });

    it("hides minor dots at zoom <= 0.40", () => {
      const at40 = getDotVisibilityAndRadius(0.40);
      expect(at40.minorOpacity).toBe(0);
      expect(at40.showMinor).toBe(false);

      const at20 = getDotVisibilityAndRadius(0.20);
      expect(at20.minorOpacity).toBe(0);
      expect(at20.showMinor).toBe(false);
      expect(at20.showMajor).toBe(true); // Major dots remain visible
    });

    it("clamps radii to comfortable screen ranges across zoom 0.2 to 3.0", () => {
      const minZoom = getDotVisibilityAndRadius(0.2);
      expect(minZoom.minorRadius).toBeGreaterThanOrEqual(0.9);
      expect(minZoom.majorRadius).toBeGreaterThanOrEqual(1.5);

      const maxZoom = getDotVisibilityAndRadius(3.0);
      expect(maxZoom.minorRadius).toBeLessThanOrEqual(1.3);
      expect(maxZoom.majorRadius).toBeLessThanOrEqual(2.3);
    });
  });
});
