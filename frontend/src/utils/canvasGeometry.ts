/**
 * Pure canvas geometry helpers.
 *
 * These helpers intentionally contain no React or DOM state so that the
 * coordinate transforms, menu clamping, marquee calculations, and wire-hit
 * projection used by the canvas can be unit-tested without a browser.
 */

import type { Position } from "../types/circuit";

export const SCHEMATIC_GRID_SIZE = 20;
export const SCHEMATIC_MAJOR_GRID = 100;

export interface ViewportTransform {
  x: number;
  y: number;
  zoom: number;
}

export interface DotPattern {
  spacing: number;
  originX: number;
  originY: number;
  dotCenterX: number;
  dotCenterY: number;
}

/**
 * Compute the userSpaceOnUse SVG pattern spacing and phase origin such that
 * pattern dot centers land precisely on (logical * zoom + viewportOffset)
 * in screen space for any logical coordinate that is a multiple of logicalSpacing.
 */
export function calculateDotPattern(
  viewport: ViewportTransform,
  logicalSpacing: number,
): DotPattern {
  const zoom = viewport.zoom || 1;
  const spacing = logicalSpacing * zoom;
  const modulo = (val: number, mod: number) => ((val % mod) + mod) % mod;
  return {
    spacing,
    originX: modulo(viewport.x - spacing / 2, spacing),
    originY: modulo(viewport.y - spacing / 2, spacing),
    dotCenterX: spacing / 2,
    dotCenterY: spacing / 2,
  };
}

export interface DotVisibilityAndRadius {
  minorOpacity: number;
  minorRadius: number;
  majorRadius: number;
  showMinor: boolean;
  showMajor: boolean;
}

/**
 * Determine adaptive dot visibility and screen-clamped dot radii.
 *
 * - Minor dots (20-unit grid): fully visible (opacity 1.0) above zoom 0.75,
 *   fades linearly between 0.75 and 0.40, completely hidden below 0.40.
 * - Major dots (100-unit grid): always visible down to min zoom (0.20),
 *   providing comfortable 20px screen intervals at 0.20 zoom without crowding.
 * - Screen-space radii are clamped to keep dots crisp without ballooning or vanishing.
 */
export function getDotVisibilityAndRadius(zoom: number): DotVisibilityAndRadius {
  const z = Math.max(0.1, zoom || 1);
  const minorOpacity = z >= 0.75 ? 1 : z <= 0.4 ? 0 : (z - 0.4) / (0.75 - 0.4);
  const minorRadius = Math.max(0.9, Math.min(1.3, 1.0 + (z - 1) * 0.15));
  const majorRadius = Math.max(1.5, Math.min(2.3, 1.8 + (z - 1) * 0.2));

  return {
    minorOpacity,
    minorRadius,
    majorRadius,
    showMinor: minorOpacity > 0.001,
    showMajor: true,
  };
}

export interface ScreenRect {
  left: number;
  top: number;
}

/**
 * Convert a viewport (client) coordinate into React Flow flow coordinates.
 *
 * React Flow applies `translate(x, y) scale(zoom)` relative to the canvas
 * pane, so the inverse is `(client - paneOrigin - translate) / zoom`.
 */
export function screenToFlow(
  point: Position,
  paneRect: ScreenRect,
  viewport: ViewportTransform,
): Position {
  const zoom = viewport.zoom || 1;
  return {
    x: (point.x - paneRect.left - viewport.x) / zoom,
    y: (point.y - paneRect.top - viewport.y) / zoom,
  };
}

/** Inverse of {@link screenToFlow}. */
export function flowToScreen(
  point: Position,
  paneRect: ScreenRect,
  viewport: ViewportTransform,
): Position {
  return {
    x: point.x * (viewport.zoom || 1) + viewport.x + paneRect.left,
    y: point.y * (viewport.zoom || 1) + viewport.y + paneRect.top,
  };
}

/** Rotate a vector/offset by a multiple of 90 degrees (clockwise, y-down). */
export function rotatePoint2D(point: Position, rotation: number): Position {
  const norm = ((rotation % 360) + 360) % 360;
  switch (norm) {
    case 90:
      return { x: -point.y, y: point.x };
    case 180:
      return { x: -point.x, y: -point.y };
    case 270:
      return { x: point.y, y: -point.x };
    default:
      return { x: point.x, y: point.y };
  }
}

/**
 * Keep a fixed-position context menu inside the viewport.
 *
 * `width`/`height` are the measured menu dimensions; `x`/`y` are the
 * requested client coordinates.
 */
export function clampMenuPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 8,
): Position {
  const maxX = Math.max(margin, viewportWidth - width - margin);
  const maxY = Math.max(margin, viewportHeight - height - margin);
  return {
    x: Math.min(Math.max(x, margin), maxX),
    y: Math.min(Math.max(y, margin), maxY),
  };
}

/** Squared distance from a point to a line segment. */
export function distanceSquaredToSegment(
  point: Position,
  start: Position,
  end: Position,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    const px = point.x - start.x;
    const py = point.y - start.y;
    return px * px + py * py;
  }

  let t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));

  const closestX = start.x + t * dx;
  const closestY = start.y + t * dy;

  const px = point.x - closestX;
  const py = point.y - closestY;
  return px * px + py * py;
}

/** Closest point on a polyline to the supplied point. */
export function closestPointOnPolyline(point: Position, points: Position[]): Position {
  if (points.length === 0) return point;
  if (points.length === 1) return { ...points[0] };

  let best = { ...points[0] };
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i];
    const end = points[i + 1];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;

    let closest: Position;
    if (lengthSquared === 0) {
      closest = { ...start };
    } else {
      let t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
      t = Math.max(0, Math.min(1, t));
      closest = { x: start.x + t * dx, y: start.y + t * dy };
    }

    const px = point.x - closest.x;
    const py = point.y - closest.y;
    const distance = px * px + py * py;

    if (distance < bestDistance) {
      bestDistance = distance;
      best = closest;
    }
  }

  return best;
}

/**
 * Sample points along an SVG path to approximate the closest point on it.
 */
export function closestPointOnSvgPath(
  path: Pick<SVGPathElement, "getTotalLength" | "getPointAtLength">,
  point: Position,
  samples = 50,
): Position {
  const totalLength = path.getTotalLength();
  if (!totalLength || totalLength <= 0) {
    return { ...point };
  }

  let bestPoint: Position = { ...point };
  let minDistance = Number.POSITIVE_INFINITY;

  for (let i = 0; i <= samples; i++) {
    const length = (i / samples) * totalLength;
    const pt = path.getPointAtLength(length);
    const distSq = (pt.x - point.x) ** 2 + (pt.y - point.y) ** 2;
    if (distSq < minDistance) {
      minDistance = distSq;
      bestPoint = { x: pt.x, y: pt.y };
    }
  }

  return bestPoint;
}

// ---------------------------------------------------------------------------
// Marquee Selection Geometries
// ---------------------------------------------------------------------------

export interface MarqueeBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function createMarqueeBox(p1: Position, p2: Position): MarqueeBox {
  return {
    minX: Math.min(p1.x, p2.x),
    minY: Math.min(p1.y, p2.y),
    maxX: Math.max(p1.x, p2.x),
    maxY: Math.max(p1.y, p2.y),
  };
}

export function isPointInMarquee(point: Position, box: MarqueeBox): boolean {
  return (
    point.x >= box.minX &&
    point.x <= box.maxX &&
    point.y >= box.minY &&
    point.y <= box.maxY
  );
}

export function isBoxIntersectingMarquee(
  elemBox: { minX: number; minY: number; maxX: number; maxY: number },
  box: MarqueeBox,
): boolean {
  return !(
    elemBox.maxX < box.minX ||
    elemBox.minX > box.maxX ||
    elemBox.maxY < box.minY ||
    elemBox.minY > box.maxY
  );
}

export function isSegmentIntersectingMarquee(
  p1: Position,
  p2: Position,
  box: MarqueeBox,
): boolean {
  // If either endpoint is inside the marquee box
  if (isPointInMarquee(p1, box) || isPointInMarquee(p2, box)) {
    return true;
  }

  // Segment bounding box vs marquee bounding box quick reject
  const segMinX = Math.min(p1.x, p2.x);
  const segMaxX = Math.max(p1.x, p2.x);
  const segMinY = Math.min(p1.y, p2.y);
  const segMaxY = Math.max(p1.y, p2.y);

  if (
    segMaxX < box.minX ||
    segMinX > box.maxX ||
    segMaxY < box.minY ||
    segMinY > box.maxY
  ) {
    return false;
  }

  // Orthogonal segment checks:
  // Horizontal segment
  if (Math.abs(p1.y - p2.y) < 1e-6) {
    const y = p1.y;
    return y >= box.minY && y <= box.maxY && segMinX <= box.maxX && segMaxX >= box.minX;
  }

  // Vertical segment
  if (Math.abs(p1.x - p2.x) < 1e-6) {
    const x = p1.x;
    return x >= box.minX && x <= box.maxX && segMinY <= box.maxY && segMaxY >= box.minY;
  }

  // General diagonal segment intersection with box edges
  const linesIntersect = (
    a: Position,
    b: Position,
    c: Position,
    d: Position,
  ): boolean => {
    const ccw = (p: Position, q: Position, r: Position) =>
      (r.y - p.y) * (q.x - p.x) > (q.y - p.y) * (r.x - p.x);
    return (
      ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d)
    );
  };

  const topLeft = { x: box.minX, y: box.minY };
  const topRight = { x: box.maxX, y: box.minY };
  const bottomLeft = { x: box.minX, y: box.maxY };
  const bottomRight = { x: box.maxX, y: box.maxY };

  return (
    linesIntersect(p1, p2, topLeft, topRight) ||
    linesIntersect(p1, p2, topRight, bottomRight) ||
    linesIntersect(p1, p2, bottomRight, bottomLeft) ||
    linesIntersect(p1, p2, bottomLeft, topLeft)
  );
}
