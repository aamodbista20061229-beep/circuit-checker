import type { CircuitComponent, Position } from "../types/circuit";

export type LabelSide = "top" | "bottom" | "left" | "right";

export interface LabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function segmentIntersectsBox(seg: Segment, box: LabelBox): boolean {
  const minX = Math.min(seg.x1, seg.x2);
  const maxX = Math.max(seg.x1, seg.x2);
  const minY = Math.min(seg.y1, seg.y2);
  const maxY = Math.max(seg.y1, seg.y2);
  return (
    maxX >= box.x &&
    minX <= box.x + box.width &&
    maxY >= box.y &&
    minY <= box.y + box.height
  );
}

function boxForSide(center: Position, side: LabelSide, w = 36, h = 16): LabelBox {
  if (side === "top") return { x: center.x - w / 2, y: center.y - 26 - h, width: w, height: h };
  if (side === "bottom") return { x: center.x - w / 2, y: center.y + 26, width: w, height: h };
  if (side === "left") return { x: center.x - 28 - w, y: center.y - h / 2, width: w, height: h };
  return { x: center.x + 28, y: center.y - h / 2, width: w, height: h };
}

export function computeLabelSide(
  comp: CircuitComponent,
  wireSegments: Segment[],
  occupiedBoxes: LabelBox[],
): { side: LabelSide; box: LabelBox } {
  const rot = ((comp.visual?.rotation ?? 0) % 360 + 360) % 360;
  const isVertical = rot === 90 || rot === 270;
  const candidates: LabelSide[] = isVertical
    ? ["right", "left", "top", "bottom"]
    : ["bottom", "top", "right", "left"];

  const center = comp.visual?.position ?? { x: 0, y: 0 };
  for (const side of candidates) {
    const box = boxForSide(center, side);
    const hitsWire = wireSegments.some((s) => segmentIntersectsBox(s, box));
    const hitsLabel = occupiedBoxes.some((b) => boxesOverlap(b, box));
    if (!hitsWire && !hitsLabel) {
      return { side, box };
    }
  }
  const fallbackSide = candidates[0];
  return { side: fallbackSide, box: boxForSide(center, fallbackSide) };
}
