import React from "react";
import { BaseEdge, getSmoothStepPath, type EdgeProps } from "@xyflow/react";

export function insertHopArcsOnHorizontalSegment(
  x1: number,
  x2: number,
  y: number,
  crossXs: number[],
  radius = 6,
): string {
  if (crossXs.length === 0) return `L ${x2} ${y}`;
  const dir = x2 >= x1 ? 1 : -1;
  const sorted = [...crossXs]
    .filter((cx) => (dir > 0 ? cx > x1 + radius && cx < x2 - radius : cx < x1 - radius && cx > x2 + radius))
    .sort((a, b) => (dir > 0 ? a - b : b - a));

  let cmd = "";
  for (const cx of sorted) {
    const startX = cx - dir * radius;
    const endX = cx + dir * radius;
    cmd += ` L ${startX} ${y} A ${radius} ${radius} 0 0 ${dir > 0 ? 1 : 0} ${endX} ${y}`;
  }
  cmd += ` L ${x2} ${y}`;
  return cmd;
}

export const WireEdge: React.FC<EdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
}) => {
  const [edgePath] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 4,
    offset: 0,
  });

  return (
    <BaseEdge
      id={id}
      path={edgePath}
      style={{
        stroke: selected ? "var(--accent)" : "var(--text-secondary)",
        strokeWidth: selected ? 2.5 : 1.75,
      }}
    />
  );
};
