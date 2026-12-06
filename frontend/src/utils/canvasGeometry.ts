/**
 * Pure canvas geometry helpers.
 *
 * These helpers intentionally contain no React or DOM state so that the
 * coordinate transforms, menu clamping and wire-hit projection used by the
 * canvas can be unit-tested without a browser.
 */

import type { Position } from "../types/circuit";

export interface ViewportTransform {
  x: number;
  y: number;
  zoom: number;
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
 * Project a flow-space point onto a rendered SVG edge path.
 *
 * React Flow renders edge paths in flow coordinates, so sampling the path and
 * selecting the nearest sample gives the actual clicked location on the wire
 * instead of the raw pointer position (which may be up to the edge interaction
 * width away from the visible stroke).
 */
export function closestPointOnSvgPath(
  path: Pick<SVGPathElement, "getTotalLength" | "getPointAtLength">,
  point: Position,
  samples = 256,
): Position {
  const totalLength = path.getTotalLength();
  if (!Number.isFinite(totalLength) || totalLength <= 0) return point;

  let best = point;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let i = 0; i <= samples; i += 1) {
    const sample = path.getPointAtLength((totalLength * i) / samples);
    const dx = sample.x - point.x;
    const dy = sample.y - point.y;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { x: sample.x, y: sample.y };
    }
  }

  return best;
}
