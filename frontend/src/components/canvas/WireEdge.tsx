import React, { useMemo } from "react";
import { BaseEdge, type EdgeProps } from "@xyflow/react";
import type { CircuitDocument, Position, WireConnection } from "../../types/circuit";
import {
  buildOrthogonalSvgPath,
  getComponentObstacleBoxes,
  routeOrthogonalConnection,
  routeOrthogonalThroughWaypoints,
  type OrthogonalRoutingResult,
} from "../../utils/wireGeometry";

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

/**
 * Builds an SVG path string through explicit waypoints.
 * If waypoints are present, connects source -> wp0 -> wp1 ... -> target.
 */
export function buildWaypointsPath(
  source: Position,
  target: Position,
  waypoints: Position[],
): string {
  if (waypoints.length === 0) {
    return `M ${source.x} ${source.y} L ${target.x} ${target.y}`;
  }
  const pts = [source, ...waypoints, target];
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i].x} ${pts[i].y}`;
  }
  return d;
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
  data,
}) => {
  const edgeData = data as
    | {
        connection?: WireConnection;
        circuit?: CircuitDocument;
        routingResult?: OrthogonalRoutingResult;
      }
    | undefined;
  const conn = edgeData?.connection;
  const circuit = edgeData?.circuit;
  const passedResult = edgeData?.routingResult;
  const waypoints = conn?.waypoints ?? [];

  const sourcePos = useMemo<Position>(() => ({ x: sourceX, y: sourceY }), [sourceX, sourceY]);
  const targetPos = useMemo<Position>(() => ({ x: targetX, y: targetY }), [targetX, targetY]);

  const routingResult = useMemo<OrthogonalRoutingResult>(() => {
    if (passedResult) return passedResult;
    if (!circuit || !conn) {
      return { status: "routable", points: [sourcePos, targetPos] };
    }
    const excludeIds = new Set<string>();
    if (conn.source.kind === "terminal") excludeIds.add(conn.source.component_id);
    if (conn.target.kind === "terminal") excludeIds.add(conn.target.component_id);
    const obstacles = getComponentObstacleBoxes(circuit, excludeIds);

    if (waypoints.length > 0) {
      return routeOrthogonalThroughWaypoints(
        sourcePos,
        waypoints,
        targetPos,
        sourcePosition,
        targetPosition,
        obstacles,
      );
    }
    return routeOrthogonalConnection(
      sourcePos,
      targetPos,
      sourcePosition,
      targetPosition,
      obstacles,
    );
  }, [passedResult, circuit, conn, waypoints, sourcePos, targetPos, sourcePosition, targetPosition]);

  if (routingResult.status === "unroutable") {
    // Unroutable: Do NOT render any drawable path between endpoints.
    // Display red warning markers with tooltip diagnostics at the endpoints.
    return (
      <g className="unroutable-wire-markers">
        <circle
          cx={sourcePos.x}
          cy={sourcePos.y}
          r={6}
          fill="#ef4444"
          stroke="#ffffff"
          strokeWidth={1.5}
        >
          <title>{routingResult.reason}</title>
        </circle>
        <circle
          cx={targetPos.x}
          cy={targetPos.y}
          r={6}
          fill="#ef4444"
          stroke="#ffffff"
          strokeWidth={1.5}
        >
          <title>{routingResult.reason}</title>
        </circle>
      </g>
    );
  }

  const edgePath = buildOrthogonalSvgPath(routingResult.points);

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: selected ? "var(--accent-primary)" : "var(--text-secondary)",
          strokeWidth: selected ? 2.5 : 1.75,
        }}
      />
      {selected &&
        waypoints.map((wp, idx) => (
          <rect
            key={`wp_${id}_${idx}`}
            x={wp.x - 3.5}
            y={wp.y - 3.5}
            width={7}
            height={7}
            fill="var(--accent-primary, #3b82f6)"
            stroke="#ffffff"
            strokeWidth={1}
            className="pointer-events-none"
          />
        ))}
    </>
  );
};

