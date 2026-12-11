import { describe, expect, it } from "vitest";
import {
  createMarqueeBox,
  isPointInMarquee,
  isBoxIntersectingMarquee,
  isSegmentIntersectingMarquee,
} from "../canvasGeometry";

describe("canvasGeometry - Marquee Selection", () => {
  it("creates a normalized bounding box from two arbitrary flow positions", () => {
    const box = createMarqueeBox({ x: 100, y: 250 }, { x: 20, y: 50 });
    expect(box).toEqual({
      minX: 20,
      minY: 50,
      maxX: 100,
      maxY: 250,
    });
  });

  it("identifies points inside and outside the marquee box", () => {
    const box = { minX: 10, minY: 10, maxX: 50, maxY: 50 };
    expect(isPointInMarquee({ x: 25, y: 25 }, box)).toBe(true);
    expect(isPointInMarquee({ x: 10, y: 50 }, box)).toBe(true); // boundary
    expect(isPointInMarquee({ x: 5, y: 25 }, box)).toBe(false);
    expect(isPointInMarquee({ x: 25, y: 60 }, box)).toBe(false);
  });

  it("checks bounding box intersection with element boxes", () => {
    const marquee = { minX: 100, minY: 100, maxX: 200, maxY: 200 };

    // Fully contained
    expect(
      isBoxIntersectingMarquee({ minX: 120, minY: 120, maxX: 160, maxY: 160 }, marquee),
    ).toBe(true);

    // Overlapping edge
    expect(
      isBoxIntersectingMarquee({ minX: 50, minY: 50, maxX: 150, maxY: 150 }, marquee),
    ).toBe(true);

    // Completely outside
    expect(
      isBoxIntersectingMarquee({ minX: 250, minY: 250, maxX: 300, maxY: 300 }, marquee),
    ).toBe(false);
  });

  it("detects orthogonal wire segment intersection with marquee", () => {
    const marquee = { minX: 100, minY: 100, maxX: 200, maxY: 200 };

    // Horizontal segment passing through marquee
    expect(
      isSegmentIntersectingMarquee({ x: 50, y: 150 }, { x: 250, y: 150 }, marquee),
    ).toBe(true);

    // Vertical segment passing through marquee
    expect(
      isSegmentIntersectingMarquee({ x: 150, y: 50 }, { x: 150, y: 250 }, marquee),
    ).toBe(true);

    // Segment entirely inside
    expect(
      isSegmentIntersectingMarquee({ x: 120, y: 120 }, { x: 180, y: 180 }, marquee),
    ).toBe(true);

    // Segment completely outside
    expect(
      isSegmentIntersectingMarquee({ x: 10, y: 10 }, { x: 50, y: 10 }, marquee),
    ).toBe(false);

    // Segment near but missing
    expect(
      isSegmentIntersectingMarquee({ x: 50, y: 90 }, { x: 250, y: 90 }, marquee),
    ).toBe(false);
  });
});
