import { getSmoothStepPath, Position as FlowPosition } from "@xyflow/react";
import type {
    CircuitDocument,
    EndpointRef,
    Position,
    WireConnection,
} from "../types/circuit";
import { getTerminalPositions, getTerminalOffsets } from "./circuitAdapter";

export interface StraightSegment {
    id: string;
    connectionId: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    orientation: "horizontal" | "vertical";
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

export interface CrossingBridge {
    id: string;
    horizontalConnectionId: string;
    verticalConnectionId: string;
    crossingX: number;
    crossingY: number;
    radius: number;
    startX: number;
    endX: number;
    y: number;
    maskPath: string;
    arcPath: string;
    selected: boolean;
}

export const BRIDGE_RADIUS = 6;
export const MIN_CROSSING_MARGIN = 8;

type HandleSide = "left" | "right" | "top" | "bottom";

const SIDE_TO_FLOW_POSITION: Record<HandleSide, FlowPosition> = {
    left: FlowPosition.Left,
    right: FlowPosition.Right,
    top: FlowPosition.Top,
    bottom: FlowPosition.Bottom,
};

function getHandleSide(offset: Position): HandleSide {
    if (offset.x < 0) return "left";
    if (offset.x > 0) return "right";
    if (offset.y < 0) return "top";
    return "bottom";
}

/**
 * Resolves absolute endpoint position and handle orientation for a terminal or junction.
 */
export function resolveEndpointInfo(
    ref: EndpointRef,
    circuit: CircuitDocument,
): { position: Position; handlePosition: FlowPosition } | null {
    if (ref.kind === "junction") {
        const j = circuit.junctions.find((item) => item.id === ref.junction_id);
        if (!j || !j.position) return null;
        return {
            position: j.position,
            handlePosition: FlowPosition.Top,
        };
    }

    const comp = circuit.components.find((c) => c.id === ref.component_id);
    if (!comp || !comp.visual) return null;

    const rot = comp.visual.rotation ?? 0;
    const termPositions = getTerminalPositions(comp.type, comp.visual.position, rot);
    const termOffsets = getTerminalOffsets(comp.type, rot);
    const termIdx = comp.terminals.findIndex((t) => t.id === ref.terminal_id);

    const idx = termIdx >= 0 ? termIdx : 0;
    const pos = termPositions[idx] ?? comp.visual.position;
    const offset = termOffsets[idx] ?? { x: 0, y: 0 };
    const side = getHandleSide(offset);

    return {
        position: pos,
        handlePosition: SIDE_TO_FLOW_POSITION[side],
    };
}

/**
 * Parses an SVG path string (such as output from getSmoothStepPath) into straight horizontal/vertical segments.
 * Corner arcs / quadratic curves (Q/C/A) are filtered out, leaving only the pure straight spans.
 */
export function decomposePathToStraightSegments(
    pathStr: string,
    connectionId: string,
): StraightSegment[] {
    const segments: StraightSegment[] = [];
    const regex = /([MLQCZ])\s*([-\d.,\s]*)/gi;
    let match: RegExpExecArray | null;
    let currentX = 0;
    let currentY = 0;
    let segIndex = 0;

    while ((match = regex.exec(pathStr)) !== null) {
        const cmd = match[1].toUpperCase();
        const args = match[2]
            ? match[2]
                .trim()
                .split(/[\s,]+/)
                .filter(Boolean)
                .map(Number)
            : [];

        if (cmd === "M" && args.length >= 2) {
            currentX = args[0];
            currentY = args[1];
        } else if (cmd === "L" && args.length >= 2) {
            const nextX = args[0];
            const nextY = args[1];
            const isHorizontal = Math.abs(currentY - nextY) < 0.001 && Math.abs(currentX - nextX) > 0.001;
            const isVertical = Math.abs(currentX - nextX) < 0.001 && Math.abs(currentY - nextY) > 0.001;

            if (isHorizontal || isVertical) {
                segments.push({
                    id: `${connectionId}_seg_${segIndex++}`,
                    connectionId,
                    x1: currentX,
                    y1: currentY,
                    x2: nextX,
                    y2: nextY,
                    orientation: isHorizontal ? "horizontal" : "vertical",
                    minX: Math.min(currentX, nextX),
                    maxX: Math.max(currentX, nextX),
                    minY: Math.min(currentY, nextY),
                    maxY: Math.max(currentY, nextY),
                });
            }
            currentX = nextX;
            currentY = nextY;
        } else if (cmd === "Q" && args.length >= 4) {
            // Q cx cy x y: updates current position to the end of the quad curve
            currentX = args[2];
            currentY = args[3];
        } else if (cmd === "C" && args.length >= 6) {
            // C cx1 cy1 cx2 cy2 x y
            currentX = args[4];
            currentY = args[5];
        }
    }

    return segments;
}

/**
 * Computes all straight segments for a single connection, honoring smooth-step routing and explicit waypoints.
 */
export function getSegmentsForConnection(
    conn: WireConnection,
    circuit: CircuitDocument,
): StraightSegment[] {
    const sourceInfo = resolveEndpointInfo(conn.source, circuit);
    const targetInfo = resolveEndpointInfo(conn.target, circuit);

    if (!sourceInfo || !targetInfo) return [];

    const waypoints = conn.waypoints ?? [];

    if (waypoints.length === 0) {
        const [path] = getSmoothStepPath({
            sourceX: sourceInfo.position.x,
            sourceY: sourceInfo.position.y,
            sourcePosition: sourceInfo.handlePosition,
            targetX: targetInfo.position.x,
            targetY: targetInfo.position.y,
            targetPosition: targetInfo.handlePosition,
            borderRadius: 4,
            offset: 0,
        });
        return decomposePathToStraightSegments(path, conn.id);
    }

    // With explicit waypoints: route through each point sequence
    const allPoints: Position[] = [sourceInfo.position, ...waypoints, targetInfo.position];
    const segments: StraightSegment[] = [];

    for (let i = 0; i < allPoints.length - 1; i++) {
        const p1 = allPoints[i];
        const p2 = allPoints[i + 1];

        if (Math.abs(p1.y - p2.y) < 0.001 && Math.abs(p1.x - p2.x) > 0.001) {
            segments.push({
                id: `${conn.id}_seg_${i}`,
                connectionId: conn.id,
                x1: p1.x,
                y1: p1.y,
                x2: p2.x,
                y2: p2.y,
                orientation: "horizontal",
                minX: Math.min(p1.x, p2.x),
                maxX: Math.max(p1.x, p2.x),
                minY: Math.min(p1.y, p2.y),
                maxY: Math.max(p1.y, p2.y),
            });
        } else if (Math.abs(p1.x - p2.x) < 0.001 && Math.abs(p1.y - p2.y) > 0.001) {
            segments.push({
                id: `${conn.id}_seg_${i}`,
                connectionId: conn.id,
                x1: p1.x,
                y1: p1.y,
                x2: p2.x,
                y2: p2.y,
                orientation: "vertical",
                minX: Math.min(p1.x, p2.x),
                maxX: Math.max(p1.x, p2.x),
                minY: Math.min(p1.y, p2.y),
                maxY: Math.max(p1.y, p2.y),
            });
        } else {
            // Orthogonal step between two non-aligned waypoints
            const [stepPath] = getSmoothStepPath({
                sourceX: p1.x,
                sourceY: p1.y,
                sourcePosition: p2.x >= p1.x ? FlowPosition.Right : FlowPosition.Left,
                targetX: p2.x,
                targetY: p2.y,
                targetPosition: p2.x >= p1.x ? FlowPosition.Left : FlowPosition.Right,
                borderRadius: 4,
                offset: 0,
            });
            segments.push(...decomposePathToStraightSegments(stepPath, `${conn.id}_leg_${i}`));
        }
    }

    return segments;
}

/**
 * Finds all valid visual crossings between wires in the circuit document.
 * A bridge is created where a horizontal wire crosses a vertical wire without sharing
 * a local junction dot or component terminal.
 */
export function findWireCrossings(
    circuit: CircuitDocument,
    selectedEdgeIds: ReadonlySet<string> = new Set(),
): CrossingBridge[] {
    // 1. Gather all straight segments grouped by orientation
    const horizontalSegments: StraightSegment[] = [];
    const verticalSegments: StraightSegment[] = [];

    for (const conn of circuit.connections) {
        const segs = getSegmentsForConnection(conn, circuit);
        for (const seg of segs) {
            if (seg.orientation === "horizontal") {
                horizontalSegments.push(seg);
            } else {
                verticalSegments.push(seg);
            }
        }
    }

    // 2. Gather forbidden local coordinates: intentional junctions and component terminals
    const junctionCoords: Position[] = circuit.junctions
        .filter((j): j is { id: string; position: Position } => Boolean(j.position))
        .map((j) => j.position);

    const terminalCoords: Position[] = [];
    for (const comp of circuit.components) {
        if (comp.visual) {
            const rot = comp.visual.rotation ?? 0;
            const terms = getTerminalPositions(comp.type, comp.visual.position, rot);
            terminalCoords.push(...terms);
        }
    }

    const isNearExcludedPoint = (x: number, y: number, radius = MIN_CROSSING_MARGIN) => {
        for (const pt of junctionCoords) {
            if (Math.hypot(pt.x - x, pt.y - y) <= radius) return true;
        }
        for (const pt of terminalCoords) {
            if (Math.hypot(pt.x - x, pt.y - y) <= radius) return true;
        }
        return false;
    };

    const bridges: CrossingBridge[] = [];
    const seenCrossings = new Set<string>();

    // 3. Test every horizontal segment against every vertical segment
    for (const hSeg of horizontalSegments) {
        for (const vSeg of verticalSegments) {
            // Must be two distinct wires
            if (hSeg.connectionId === vSeg.connectionId) continue;

            const crossX = vSeg.x1; // x coordinate of vertical wire
            const crossY = hSeg.y1; // y coordinate of horizontal wire

            // Margin check: crossing must be inside both straight segments with safe margin from bends/ends
            if (
                crossX < hSeg.minX + MIN_CROSSING_MARGIN ||
                crossX > hSeg.maxX - MIN_CROSSING_MARGIN ||
                crossY < vSeg.minY + MIN_CROSSING_MARGIN ||
                crossY > vSeg.maxY - MIN_CROSSING_MARGIN
            ) {
                continue;
            }

            // Check if this crossing point coincides with an intentional junction or terminal
            if (isNearExcludedPoint(crossX, crossY, MIN_CROSSING_MARGIN)) {
                continue;
            }

            const key = `${hSeg.connectionId}__${vSeg.connectionId}__${crossX}__${crossY}`;
            if (seenCrossings.has(key)) continue;
            seenCrossings.add(key);

            const r = BRIDGE_RADIUS;
            const startX = crossX - r;
            const endX = crossX + r;
            const isSelected = selectedEdgeIds.has(hSeg.connectionId);

            bridges.push({
                id: `bridge_${hSeg.connectionId}_${vSeg.connectionId}_${Math.round(crossX)}_${Math.round(crossY)}`,
                horizontalConnectionId: hSeg.connectionId,
                verticalConnectionId: vSeg.connectionId,
                crossingX: crossX,
                crossingY: crossY,
                radius: r,
                startX,
                endX,
                y: crossY,
                maskPath: `M ${startX} ${crossY} L ${endX} ${crossY}`,
                arcPath: `M ${startX} ${crossY} A ${r} ${r} 0 0 1 ${endX} ${crossY}`,
                selected: isSelected,
            });
        }
    }

    // Sort bridges on the same horizontal wire from left to right
    bridges.sort((a, b) => {
        if (a.y !== b.y) return a.y - b.y;
        return a.crossingX - b.crossingX;
    });

    return bridges;
}

