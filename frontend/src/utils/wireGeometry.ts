import { Position as FlowPosition } from "@xyflow/react";
import type {
    CircuitComponent,
    CircuitDocument,
    EndpointRef,
    Position,
    WireConnection,
} from "../types/circuit";
import { getTerminalPositions, getTerminalOffsets, snapToGrid } from "./circuitAdapter";
import { distanceSquaredToSegment, SCHEMATIC_GRID_SIZE } from "./canvasGeometry";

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

export interface ObstacleBox {
    id: string;
    componentId?: string;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

export type OrthogonalRoutingResult =
  | {
      status: "routable";
      points: Position[];
    }
  | {
      status: "unroutable";
      reason: string;
      sourceAnchor: Position;
      targetAnchor: Position;
    };

export interface CircuitRoutingState {
  routingMap: Map<string, OrthogonalRoutingResult>;
  unroutableConnectionIds: Set<string>;
  allStraightSegments: StraightSegment[];
}

export const BRIDGE_RADIUS = 6;
export const MIN_CROSSING_MARGIN = 6;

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
): { position: Position; handlePosition?: FlowPosition } | null {
    if (ref.kind === "junction") {
        const j = circuit.junctions.find((item) => item.id === ref.junction_id);
        if (!j || !j.position) return null;
        return {
            position: j.position,
            handlePosition: undefined,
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

export function getTerminalFlowPosition(
    type: any,
    rotation: number,
    terminalIndex: number,
): FlowPosition {
    const offsets = getTerminalOffsets(type, rotation);
    const offset = offsets[terminalIndex] ?? { x: 0, y: 0 };
    const side = getHandleSide(offset);
    return SIDE_TO_FLOW_POSITION[side];
}

/**
 * Extracts component body bounding boxes for collision-avoidance during routing.
 * - Standard 2-terminal components (80x40): protected body box is [pos.x - 26..pos.x + 26, pos.y - 16..pos.y + 16] (rotated appropriately).
 * - Ground symbol (40x40): protected stem box and protected plates box covering the full visible symbol geometry.
 */
export function getComponentObstacleBoxes(
    circuit: { components: Array<CircuitComponent> },
    excludeComponentIds?: ReadonlySet<string>,
): ObstacleBox[] {
    const boxes: ObstacleBox[] = [];
    for (const comp of circuit.components) {
        if (excludeComponentIds?.has(comp.id)) continue;
        if (!comp.visual) continue;
        const pos = comp.visual.position;
        const rot = ((comp.visual.rotation ?? 0) % 360 + 360) % 360;

        if (comp.type === "ground") {
            // Ground viewBox 40x40 (center 20, 20). Pin lead 20px from center.
            // Stem: 18px along pin axis. Plates: 3 bars across plates axis.
            if (rot === 0) {
                // Pin at (pos.x, pos.y - 20) pointing up
                boxes.push({ id: `${comp.id}_stem`, componentId: comp.id, minX: pos.x - 4, maxX: pos.x + 4, minY: pos.y - 20, maxY: pos.y - 2 }); // Stem
                boxes.push({ id: `${comp.id}_plates`, componentId: comp.id, minX: pos.x - 16, maxX: pos.x + 16, minY: pos.y - 2, maxY: pos.y + 12 }); // Plates
            } else if (rot === 90) {
                // Pin at (pos.x + 20, pos.y) pointing right
                boxes.push({ id: `${comp.id}_stem`, componentId: comp.id, minX: pos.x + 2, maxX: pos.x + 20, minY: pos.y - 4, maxY: pos.y + 4 }); // Stem
                boxes.push({ id: `${comp.id}_plates`, componentId: comp.id, minX: pos.x - 12, maxX: pos.x + 2, minY: pos.y - 16, maxY: pos.y + 16 }); // Plates
            } else if (rot === 180) {
                // Pin at (pos.x, pos.y + 20) pointing down
                boxes.push({ id: `${comp.id}_stem`, componentId: comp.id, minX: pos.x - 4, maxX: pos.x + 4, minY: pos.y + 2, maxY: pos.y + 20 }); // Stem
                boxes.push({ id: `${comp.id}_plates`, componentId: comp.id, minX: pos.x - 16, maxX: pos.x + 16, minY: pos.y - 12, maxY: pos.y + 2 }); // Plates
            } else {
                // Pin at (pos.x - 20, pos.y) pointing left
                boxes.push({ id: `${comp.id}_stem`, componentId: comp.id, minX: pos.x - 20, maxX: pos.x - 2, minY: pos.y - 4, maxY: pos.y + 4 }); // Stem
                boxes.push({ id: `${comp.id}_plates`, componentId: comp.id, minX: pos.x - 2, maxX: pos.x + 12, minY: pos.y - 16, maxY: pos.y + 16 }); // Plates
            }
        } else {
            // Standard 2-terminal components (80x40 footprint)
            if (rot === 0 || rot === 180) {
                boxes.push({ id: comp.id, componentId: comp.id, minX: pos.x - 26, maxX: pos.x + 26, minY: pos.y - 16, maxY: pos.y + 16 });
            } else {
                boxes.push({ id: comp.id, componentId: comp.id, minX: pos.x - 16, maxX: pos.x + 16, minY: pos.y - 26, maxY: pos.y + 26 });
            }
        }
    }
    return boxes;
}

export function getWireAttachmentPoints(
  wireSegments: StraightSegment[],
  gridSize = SCHEMATIC_GRID_SIZE,
): Position[] {
  const points: Position[] = [];
  const seen = new Set<string>();

  for (const seg of wireSegments) {
    if (seg.orientation === "horizontal") {
      const y = Math.round(seg.y1 / gridSize) * gridSize;
      const startX = Math.ceil(seg.minX / gridSize) * gridSize;
      const endX = Math.floor(seg.maxX / gridSize) * gridSize;
      for (let x = startX; x <= endX; x += gridSize) {
        const key = `${x},${y}`;
        if (!seen.has(key)) {
          seen.add(key);
          points.push({ x, y });
        }
      }
    } else {
      const x = Math.round(seg.x1 / gridSize) * gridSize;
      const startY = Math.ceil(seg.minY / gridSize) * gridSize;
      const endY = Math.floor(seg.maxY / gridSize) * gridSize;
      for (let y = startY; y <= endY; y += gridSize) {
        const key = `${x},${y}`;
        if (!seen.has(key)) {
          seen.add(key);
          points.push({ x, y });
        }
      }
    }
  }

  return points;
}

export function segmentIntersectsBox(p1: Position, p2: Position, box: ObstacleBox): boolean {
    const minX = Math.min(p1.x, p2.x);
    const maxX = Math.max(p1.x, p2.x);
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);

    if (p1.y === p2.y) {
        return p1.y > box.minY && p1.y < box.maxY && maxX > box.minX && minX < box.maxX;
    }
    if (p1.x === p2.x) {
        return p1.x > box.minX && p1.x < box.maxX && maxY > box.minY && minY < box.maxY;
    }
    return maxX > box.minX && minX < box.maxX && maxY > box.minY && minY < box.maxY;
}

export function pathIntersectsObstacles(points: Position[], obstacles: ObstacleBox[]): boolean {
    if (obstacles.length === 0 || points.length <= 1) return false;
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        for (const box of obstacles) {
            if (segmentIntersectsBox(p1, p2, box)) {
                return true;
            }
        }
    }
    return false;
}

export interface SnapTargetResult {
  point: Position;
  target:
    | { kind: "junction"; junctionId: string }
    | { kind: "terminal"; componentId: string; terminalId: string }
    | { kind: "segment"; connectionId: string; segmentIndex: number }
    | { kind: "grid" };
}

/**
 * Snapping candidate finder with strict precedence:
 * Priority 1: Existing Junctions within snapRadius (default 15px)
 * Priority 2: Component Terminals within snapRadius (default 15px)
 * Priority 3: Wire Segments within snapRadius (default 15px, projecting to orthogonal point)
 * Priority 4: 20px Dot Grid fallback
 */
export function findSnapTarget(
  cursor: Position,
  circuit: {
    junctions: Array<{ id: string; position: Position | null }>;
    components: Array<{
      id: string;
      type: string;
      visual: { position: Position; rotation?: number } | null;
      terminals: Array<{ id: string }>;
    }>;
  },
  wireSegments: StraightSegment[] = [],
  snapRadius = 15,
  gridSize = SCHEMATIC_GRID_SIZE,
): SnapTargetResult {
  const safeCursor: Position = {
    x: Number.isFinite(cursor?.x) ? cursor.x : 0,
    y: Number.isFinite(cursor?.y) ? cursor.y : 0,
  };

  // 1. Junctions
  let bestJunc: { id: string; point: Position; distSq: number } | null = null;
  for (const junc of circuit.junctions) {
    if (!junc.position) continue;
    const dx = junc.position.x - safeCursor.x;
    const dy = junc.position.y - safeCursor.y;
    const distSq = dx * dx + dy * dy;
    if (distSq <= snapRadius * snapRadius && (!bestJunc || distSq < bestJunc.distSq)) {
      bestJunc = { id: junc.id, point: junc.position, distSq };
    }
  }
  if (bestJunc) {
    return {
      point: bestJunc.point,
      target: { kind: "junction", junctionId: bestJunc.id },
    };
  }

  // 2. Component Terminals
  let bestTerm: { componentId: string; terminalId: string; point: Position; distSq: number } | null = null;
  for (const comp of circuit.components) {
    if (!comp.visual) continue;
    const rot = comp.visual.rotation ?? 0;
    const termPositions = getTerminalPositions(comp.type as any, comp.visual.position, rot);
    for (let idx = 0; idx < comp.terminals.length; idx++) {
      const term = comp.terminals[idx];
      const pos = termPositions[idx];
      if (!pos) continue;
      const dx = pos.x - safeCursor.x;
      const dy = pos.y - safeCursor.y;
      const distSq = dx * dx + dy * dy;
      if (distSq <= snapRadius * snapRadius && (!bestTerm || distSq < bestTerm.distSq)) {
        bestTerm = {
          componentId: comp.id,
          terminalId: term.id,
          point: pos,
          distSq,
        };
      }
    }
  }
  if (bestTerm) {
    return {
      point: bestTerm.point,
      target: { kind: "terminal", componentId: bestTerm.componentId, terminalId: bestTerm.terminalId },
    };
  }

  // 3. Wire Segments (snap strictly to 20px grid dots along the wire segment)
  let bestSeg: {
    connectionId: string;
    segmentIndex: number;
    point: Position;
    distSq: number;
    existingJunctionId?: string;
  } | null = null;

  for (let idx = 0; idx < wireSegments.length; idx++) {
    const seg = wireSegments[idx];
    const p1: Position = { x: seg.x1, y: seg.y1 };
    const p2: Position = { x: seg.x2, y: seg.y2 };
    const distSq = distanceSquaredToSegment(safeCursor, p1, p2);

    if (distSq <= snapRadius * snapRadius) {
      // Find the nearest discrete 20px grid dot along this wire segment
      let dotX = safeCursor.x;
      let dotY = safeCursor.y;

      if (seg.orientation === "horizontal") {
        dotY = Math.round(seg.y1 / gridSize) * gridSize;
        const candidateX = Math.round(safeCursor.x / gridSize) * gridSize;
        // Clamp to segment span rounded to grid
        const minGridX = Math.ceil(seg.minX / gridSize) * gridSize;
        const maxGridX = Math.floor(seg.maxX / gridSize) * gridSize;
        dotX = Math.max(minGridX, Math.min(maxGridX, candidateX));
      } else {
        dotX = Math.round(seg.x1 / gridSize) * gridSize;
        const candidateY = Math.round(safeCursor.y / gridSize) * gridSize;
        const minGridY = Math.ceil(seg.minY / gridSize) * gridSize;
        const maxGridY = Math.floor(seg.maxY / gridSize) * gridSize;
        dotY = Math.max(minGridY, Math.min(maxGridY, candidateY));
      }

      const dotDistSq = (dotX - safeCursor.x) * (dotX - safeCursor.x) + (dotY - safeCursor.y) * (dotY - safeCursor.y);

      // Check if an existing junction already sits at this exact coordinate
      const matchingJunc = circuit.junctions.find(
        (j) => j.position && Math.abs(j.position.x - dotX) < 1e-4 && Math.abs(j.position.y - dotY) < 1e-4,
      );

      if (!bestSeg || dotDistSq < bestSeg.distSq) {
        bestSeg = {
          connectionId: seg.connectionId,
          segmentIndex: idx,
          point: { x: dotX, y: dotY },
          distSq: dotDistSq,
          existingJunctionId: matchingJunc?.id,
        };
      }
    }
  }

  if (bestSeg) {
    if (bestSeg.existingJunctionId) {
      return {
        point: bestSeg.point,
        target: { kind: "junction", junctionId: bestSeg.existingJunctionId },
      };
    }
    return {
      point: bestSeg.point,
      target: { kind: "segment", connectionId: bestSeg.connectionId, segmentIndex: bestSeg.segmentIndex },
    };
  }

  // 4. Grid snap fallback
  return {
    point: snapToGrid(safeCursor, gridSize),
    target: { kind: "grid" },
  };
}

export function getLeadVector(flowPos?: FlowPosition): Position | null {
    if (!flowPos) return null;
    switch (flowPos) {
        case FlowPosition.Left: return { x: -1, y: 0 };
        case FlowPosition.Right: return { x: 1, y: 0 };
        case FlowPosition.Top: return { x: 0, y: -1 };
        case FlowPosition.Bottom: return { x: 0, y: 1 };
        default: return null;
    }
}

export function pathObeysLeadConstraints(
    path: Position[],
    sourcePos?: FlowPosition,
    targetPos?: FlowPosition,
): boolean {
    if (path.length < 2) return true;
    const dirS = getLeadVector(sourcePos);
    if (dirS) {
        const dx = path[1].x - path[0].x;
        const dy = path[1].y - path[0].y;
        if (dirS.x !== 0 && (dy !== 0 || Math.sign(dx) !== dirS.x)) return false;
        if (dirS.y !== 0 && (dx !== 0 || Math.sign(dy) !== dirS.y)) return false;
    }
    const dirT = getLeadVector(targetPos);
    if (dirT) {
        const last = path[path.length - 1];
        const prev = path[path.length - 2];
        const dx = last.x - prev.x;
        const dy = last.y - prev.y;
        // Arrival vector into target must be -dirT (from outside towards terminal)
        if (dirT.x !== 0 && (dy !== 0 || Math.sign(dx) !== -dirT.x)) return false;
        if (dirT.y !== 0 && (dx !== 0 || Math.sign(dy) !== -dirT.y)) return false;
    }
    return true;
}

/**
 * Generates canonical 90-degree orthogonal candidate routes based on terminal orientations.
 */
export function generateCanonicalCandidates(
    source: Position,
    target: Position,
    sourcePos?: FlowPosition,
    targetPos?: FlowPosition,
    gridSize = SCHEMATIC_GRID_SIZE,
): Position[][] {
    const candidates: Position[][] = [];
    const dirS = getLeadVector(sourcePos);
    const dirT = getLeadVector(targetPos);

    const sApp: Position = dirS
        ? { x: source.x + dirS.x * gridSize, y: source.y + dirS.y * gridSize }
        : source;
    const tApp: Position = dirT
        ? { x: target.x + dirT.x * gridSize, y: target.y + dirT.y * gridSize }
        : target;

    // Direct collinear if start and target align and directions allow it
    if (source.x === target.x || source.y === target.y) {
        const direct = [source, target];
        if (pathObeysLeadConstraints(direct, sourcePos, targetPos)) {
            candidates.push(direct);
        }
    }

    const midX = snapToGrid({ x: (sApp.x + tApp.x) / 2, y: 0 }, gridSize).x;
    const midY = snapToGrid({ x: 0, y: (sApp.y + tApp.y) / 2 }, gridSize).y;

    const baseIntermediate: Position[][] = [];

    // Collinear between approach points
    if (sApp.x === tApp.x || sApp.y === tApp.y) {
        baseIntermediate.push([sApp, tApp]);
    }

    // Corner routes between approach points
    baseIntermediate.push([sApp, { x: tApp.x, y: sApp.y }, tApp]);
    baseIntermediate.push([sApp, { x: sApp.x, y: tApp.y }, tApp]);

    // Z-bends / Mid-splits
    baseIntermediate.push([sApp, { x: midX, y: sApp.y }, { x: midX, y: tApp.y }, tApp]);
    baseIntermediate.push([sApp, { x: sApp.x, y: midY }, { x: tApp.x, y: midY }, tApp]);

    // U-bends and outer perimeters
    const minX = Math.min(source.x, target.x);
    const maxX = Math.max(source.x, target.x);
    const minY = Math.min(source.y, target.y);
    const maxY = Math.max(source.y, target.y);

    const offsets = [gridSize, gridSize * 2, gridSize * 3];
    for (const off of offsets) {
        baseIntermediate.push([sApp, { x: minX - off, y: sApp.y }, { x: minX - off, y: tApp.y }, tApp]);
        baseIntermediate.push([sApp, { x: maxX + off, y: sApp.y }, { x: maxX + off, y: tApp.y }, tApp]);
        baseIntermediate.push([sApp, { x: sApp.x, y: minY - off }, { x: tApp.x, y: minY - off }, tApp]);
        baseIntermediate.push([sApp, { x: sApp.x, y: maxY + off }, { x: tApp.x, y: maxY + off }, tApp]);
    }

    for (const inter of baseIntermediate) {
        const full: Position[] = [source];
        if (dirS) full.push(sApp);
        for (let i = 1; i < inter.length - 1; i++) {
            full.push(inter[i]);
        }
        if (dirT) full.push(tApp);
        full.push(target);

        const simplified = simplifyWaypoints(full);
        if (pathObeysLeadConstraints(simplified, sourcePos, targetPos)) {
            candidates.push(simplified);
        }
    }

    return candidates;
}

/**
 * A* orthogonal grid pathfinder running on the schematic 20px grid.
 * Finds the shortest collision-free route with minimal turns and strict endpoint lead constraints.
 */
export function findAStarOrthogonalPath(
    source: Position,
    target: Position,
    obstacles: ObstacleBox[] = [],
    sourcePos?: FlowPosition,
    targetPos?: FlowPosition,
    gridSize = SCHEMATIC_GRID_SIZE,
): Position[] | null {
    const startX = Math.round(source.x / gridSize) * gridSize;
    const startY = Math.round(source.y / gridSize) * gridSize;
    const goalX = Math.round(target.x / gridSize) * gridSize;
    const goalY = Math.round(target.y / gridSize) * gridSize;

    if (startX === goalX && startY === goalY) {
        return [source, target];
    }

    const dirS = getLeadVector(sourcePos);
    const dirT = getLeadVector(targetPos);

    const minX = Math.min(startX, goalX) - 200;
    const maxX = Math.max(startX, goalX) + 200;
    const minY = Math.min(startY, goalY) - 200;
    const maxY = Math.max(startY, goalY) + 200;

    const DIRS = [
        { dx: gridSize, dy: 0 },
        { dx: -gridSize, dy: 0 },
        { dx: 0, dy: gridSize },
        { dx: 0, dy: -gridSize },
    ];

    interface NodeItem {
        x: number;
        y: number;
        dirIdx: number;
        cost: number;
        priority: number;
    }

    const keyOf = (x: number, y: number, dirIdx: number) => `${x},${y},${dirIdx}`;
    const openSet: NodeItem[] = [
        { x: startX, y: startY, dirIdx: -1, cost: 0, priority: Math.abs(startX - goalX) + Math.abs(startY - goalY) },
    ];
    const cameFrom = new Map<string, { x: number; y: number; dirIdx: number }>();
    const costSoFar = new Map<string, number>();
    costSoFar.set(keyOf(startX, startY, -1), 0);

    let iterations = 0;
    const maxIterations = 2000;

    while (openSet.length > 0 && iterations++ < maxIterations) {
        let bestIdx = 0;
        for (let i = 1; i < openSet.length; i++) {
            if (openSet[i].priority < openSet[bestIdx].priority) {
                bestIdx = i;
            }
        }
        const current = openSet.splice(bestIdx, 1)[0];

        if (current.x === goalX && current.y === goalY) {
            const path: Position[] = [{ x: goalX, y: goalY }];
            let curr = current;
            while (curr.dirIdx !== -1) {
                const prev = cameFrom.get(keyOf(curr.x, curr.y, curr.dirIdx));
                if (!prev) break;
                path.push({ x: prev.x, y: prev.y });
                curr = prev as NodeItem;
            }
            path.reverse();
            path[0] = source;
            path[path.length - 1] = target;

            if (pathObeysLeadConstraints(path, sourcePos, targetPos)) {
                return path;
            }
            // If lead constraints are violated at goal, continue searching
            continue;
        }

        for (let d = 0; d < 4; d++) {
            const moveDir = DIRS[d];

            // If at source and source has forced lead direction, enforce it on first step
            if (current.x === startX && current.y === startY && dirS) {
                if (Math.sign(moveDir.dx) !== dirS.x || Math.sign(moveDir.dy) !== dirS.y) {
                    continue;
                }
            }

            const nx = current.x + moveDir.dx;
            const ny = current.y + moveDir.dy;

            // If entering goal and target has forced lead direction, arrival must be along -dirT
            if (nx === goalX && ny === goalY && dirT) {
                if (Math.sign(moveDir.dx) !== -dirT.x || Math.sign(moveDir.dy) !== -dirT.y) {
                    continue;
                }
            }

            if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;

            if (!(nx === goalX && ny === goalY)) {
                let inObstacle = false;
                for (const box of obstacles) {
                    if (nx > box.minX && nx < box.maxX && ny > box.minY && ny < box.maxY) {
                        inObstacle = true;
                        break;
                    }
                }
                if (inObstacle) continue;
            }

            // Check segment collision with obstacles
            if (segmentIntersectsAnyBox({ x: current.x, y: current.y }, { x: nx, y: ny }, obstacles)) {
                continue;
            }

            const turnPenalty = current.dirIdx !== -1 && current.dirIdx !== d ? 30 : 0;
            const newCost = current.cost + gridSize + turnPenalty;
            const nKey = keyOf(nx, ny, d);

            if (!costSoFar.has(nKey) || newCost < costSoFar.get(nKey)!) {
                costSoFar.set(nKey, newCost);
                const heuristic = Math.abs(nx - goalX) + Math.abs(ny - goalY);
                openSet.push({
                    x: nx,
                    y: ny,
                    dirIdx: d,
                    cost: newCost,
                    priority: newCost + heuristic,
                });
                cameFrom.set(nKey, current);
            }
        }
    }

    return null;
}

export function segmentIntersectsAnyBox(p1: Position, p2: Position, obstacles: ObstacleBox[]): boolean {
    for (const box of obstacles) {
        if (segmentIntersectsBox(p1, p2, box)) {
            return true;
        }
    }
    return false;
}

/**
 * Computes a strictly orthogonal connection between two endpoints.
 * First checks collinear straight line, then canonical EDA candidates, then A* grid routing.
 * Returns an OrthogonalRoutingResult discriminated union. Never falls back to direct diagonal lines.
 */
export function routeOrthogonalConnection(
    source: Position,
    target: Position,
    sourcePos?: FlowPosition,
    targetPos?: FlowPosition,
    obstacles: ObstacleBox[] = [],
): OrthogonalRoutingResult {
    if (source.x === target.x && source.y === target.y) {
        return { status: "routable", points: [source] };
    }

    // 1. Direct straight line if aligned and lead constraints satisfied
    if (source.x === target.x || source.y === target.y) {
        const straight = [source, target];
        if (pathObeysLeadConstraints(straight, sourcePos, targetPos) && !pathIntersectsObstacles(straight, obstacles)) {
            return { status: "routable", points: straight };
        }
    }

    // 2. Canonical EDA candidates
    const candidates = generateCanonicalCandidates(source, target, sourcePos, targetPos);
    let bestCandidate: Position[] | null = null;
    let bestScore = Infinity;

    for (const cand of candidates) {
        const simplified = simplifyWaypoints(cand, obstacles);
        if (pathObeysLeadConstraints(simplified, sourcePos, targetPos) && !pathIntersectsObstacles(simplified, obstacles)) {
            let turns = 0;
            let length = 0;
            for (let i = 0; i < simplified.length - 1; i++) {
                length += Math.abs(simplified[i + 1].x - simplified[i].x) + Math.abs(simplified[i + 1].y - simplified[i].y);
                if (i > 0) turns++;
            }
            const score = turns * 100 + length;
            if (score < bestScore) {
                bestScore = score;
                bestCandidate = simplified;
            }
        }
    }

    if (bestCandidate) {
        return { status: "routable", points: bestCandidate };
    }

    // 3. A* search around obstacles
    const aStarPath = findAStarOrthogonalPath(source, target, obstacles, sourcePos, targetPos);
    if (aStarPath && aStarPath.length > 0) {
        const simplified = simplifyWaypoints(aStarPath, obstacles);
        if (pathObeysLeadConstraints(simplified, sourcePos, targetPos) && !pathIntersectsObstacles(simplified, obstacles)) {
            return { status: "routable", points: simplified };
        }
    }

    // 4. Unroutable: Failure without drawable points
    return {
        status: "unroutable",
        reason: "Wire cannot be routed without obstacle collision.",
        sourceAnchor: source,
        targetAnchor: target,
    };
}

/**
 * Routes strictly orthogonally through intermediate user-defined waypoints.
 * Every leg must succeed; failure in any leg immediately marks the entire route as unroutable.
 */
export function routeOrthogonalThroughWaypoints(
    source: Position,
    waypoints: Position[],
    target: Position,
    sourcePos?: FlowPosition,
    targetPos?: FlowPosition,
    obstacles: ObstacleBox[] = [],
): OrthogonalRoutingResult {
    const anchors = [source, ...waypoints, target];
    const fullPath: Position[] = [anchors[0]];

    for (let i = 0; i < anchors.length - 1; i++) {
        const p1 = anchors[i];
        const p2 = anchors[i + 1];

        const isStart = i === 0;
        const isEnd = i === anchors.length - 2;
        const sPos = isStart ? sourcePos : undefined;
        const tPos = isEnd ? targetPos : undefined;

        const legResult = routeOrthogonalConnection(p1, p2, sPos, tPos, obstacles);
        if (legResult.status === "unroutable") {
            return {
                status: "unroutable",
                reason: `Waypoint leg ${i + 1} cannot be routed without obstacle collision.`,
                sourceAnchor: source,
                targetAnchor: target,
            };
        }

        const leg = legResult.points;
        for (let j = 1; j < leg.length; j++) {
            fullPath.push(leg[j]);
        }
    }

    // Preserve waypoints by only simplifying within legs, not removing explicit waypoints
    const waypointKeySet = new Set(waypoints.map((w) => `${w.x},${w.y}`));
    const deduped: Position[] = [fullPath[0]];
    for (let i = 1; i < fullPath.length; i++) {
        const prev = deduped[deduped.length - 1];
        const curr = fullPath[i];
        if (prev.x !== curr.x || prev.y !== curr.y) {
            deduped.push(curr);
        }
    }

    if (deduped.length <= 2) {
        return { status: "routable", points: deduped };
    }

    const result: Position[] = [deduped[0]];
    for (let i = 1; i < deduped.length - 1; i++) {
        const prev = result[result.length - 1];
        const curr = deduped[i];
        const next = deduped[i + 1];

        const isUserWaypoint = waypointKeySet.has(`${curr.x},${curr.y}`);
        const isCollinearX = prev.x === curr.x && curr.x === next.x;
        const isCollinearY = prev.y === curr.y && curr.y === next.y;

        if (isUserWaypoint || (!isCollinearX && !isCollinearY)) {
            result.push(curr);
        }
    }
    result.push(deduped[deduped.length - 1]);

    // Final safety check: ensure simplified full path does not collide with obstacles
    if (pathIntersectsObstacles(result, obstacles)) {
        return { status: "routable", points: deduped };
    }

    return { status: "routable", points: result };
}

/**
 * Builds an SVG path string from strictly orthogonal points with sharp 90-degree corners.
 */
export function buildOrthogonalSvgPath(points: Position[]): string {
    if (points.length === 0) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    const simplified = simplifyWaypoints(points);
    let d = `M ${simplified[0].x} ${simplified[0].y}`;
    for (let i = 1; i < simplified.length; i++) {
        d += ` L ${simplified[i].x} ${simplified[i].y}`;
    }
    return d;
}

/**
 * Calculates orthogonal routing waypoints between fromPoint and toPoint.
 * If points are aligned, returns [].
 * If non-aligned, chooses horizontal-first bend unless preferredVertical is true.
 * If obstacles are provided, routes collision-free around obstacles.
 */
export function calculateOrthogonalRoute(
    fromPoint: Position,
    toPoint: Position,
    preferredVertical = false,
    obstacles: ObstacleBox[] = [],
): Position[] {
    if (fromPoint.x === toPoint.x || fromPoint.y === toPoint.y) {
        return [];
    }

    const cand1 = preferredVertical ? { x: fromPoint.x, y: toPoint.y } : { x: toPoint.x, y: fromPoint.y };
    const cand2 = preferredVertical ? { x: toPoint.x, y: fromPoint.y } : { x: fromPoint.x, y: toPoint.y };

    if (obstacles.length > 0) {
        if (!pathIntersectsObstacles([fromPoint, cand1, toPoint], obstacles)) {
            return [cand1];
        }
        if (!pathIntersectsObstacles([fromPoint, cand2, toPoint], obstacles)) {
            return [cand2];
        }
        const routed = routeOrthogonalConnection(fromPoint, toPoint, FlowPosition.Right, FlowPosition.Left, obstacles);
        if (routed.status === "routable") {
            return routed.points.slice(1, -1);
        }
        return [cand1];
    }

    return [cand1];
}

/**
 * Prunes collinear and duplicate sequential points from a waypoint list.
 * Optionally verifies that intermediate point removal does not cause an obstacle collision.
 */
export function simplifyWaypoints(points: Position[], obstacles: ObstacleBox[] = []): Position[] {
  if (points.length <= 1) return [...points];

  // 1. Remove consecutive duplicates
  const deduped: Position[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = deduped[deduped.length - 1];
    const curr = points[i];
    if (prev.x !== curr.x || prev.y !== curr.y) {
      deduped.push(curr);
    }
  }

  if (deduped.length <= 2) return deduped;

  // 2. Remove collinear intermediate points with collision protection
  const result: Position[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = result[result.length - 1];
    const curr = deduped[i];
    const next = deduped[i + 1];

    const isCollinearX = prev.x === curr.x && curr.x === next.x;
    const isCollinearY = prev.y === curr.y && curr.y === next.y;

    if (isCollinearX || isCollinearY) {
      // Check if skipping curr causes a collision
      if (obstacles.length > 0 && segmentIntersectsAnyBox(prev, next, obstacles)) {
        result.push(curr);
      }
    } else {
      result.push(curr);
    }
  }
  result.push(deduped[deduped.length - 1]);
  return result;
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

export function decomposePathPointsToStraightSegments(
    points: Position[],
    connectionId: string,
): StraightSegment[] {
    const segments: StraightSegment[] = [];
    if (points.length < 2) return segments;
    const simplified = simplifyWaypoints(points);
    let segIndex = 0;
    for (let i = 0; i < simplified.length - 1; i++) {
        const p1 = simplified[i];
        const p2 = simplified[i + 1];
        const isHorizontal = Math.abs(p1.y - p2.y) < 0.001 && Math.abs(p1.x - p2.x) > 0.001;
        const isVertical = Math.abs(p1.x - p2.x) < 0.001 && Math.abs(p1.y - p2.y) > 0.001;

        if (isHorizontal) {
            segments.push({
                id: `${connectionId}_seg_${segIndex++}`,
                connectionId,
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
        } else if (isVertical) {
            segments.push({
                id: `${connectionId}_seg_${segIndex++}`,
                connectionId,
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
        }
    }
    return segments;
}

/**
 * Computes single-source authoritative routing for all connections in a circuit document.
 * Determines collision-free orthogonal geometry or marks unroutable connections with failure diagnostic.
 */
export function computeCircuitRouting(circuit: CircuitDocument): CircuitRoutingState {
    const routingMap = new Map<string, OrthogonalRoutingResult>();
    const unroutableConnectionIds = new Set<string>();
    const allStraightSegments: StraightSegment[] = [];

    const allObstacles = getComponentObstacleBoxes(circuit);

    for (const conn of circuit.connections) {
        const sourceInfo = resolveEndpointInfo(conn.source, circuit);
        const targetInfo = resolveEndpointInfo(conn.target, circuit);

        if (!sourceInfo || !targetInfo) {
            const fallbackPos: Position = { x: 0, y: 0 };
            const unroutableRes: OrthogonalRoutingResult = {
                status: "unroutable",
                reason: `Could not resolve endpoint positions for wire ${conn.id}.`,
                sourceAnchor: sourceInfo?.position ?? fallbackPos,
                targetAnchor: targetInfo?.position ?? fallbackPos,
            };
            routingMap.set(conn.id, unroutableRes);
            unroutableConnectionIds.add(conn.id);
            continue;
        }

        // Determine obstacle exclusions:
        // Exclude only the specific component attached to source/target pin
        const excludeIds = new Set<string>();
        if (conn.source.kind === "terminal") excludeIds.add(conn.source.component_id);
        if (conn.target.kind === "terminal") excludeIds.add(conn.target.component_id);

        // If source or target is a junction coincident with a ground pin, exempt that ground component
        if (conn.source.kind === "junction") {
            const jId = conn.source.junction_id;
            const junc = circuit.junctions.find((j) => j.id === jId);
            if (junc?.position) {
                for (const comp of circuit.components) {
                    if (comp.type === "ground" && comp.visual?.position) {
                        const rot = comp.visual.rotation ?? 0;
                        const pin = getTerminalPositions("ground", comp.visual.position, rot)[0];
                        if (pin && Math.abs(pin.x - junc.position.x) < 1e-4 && Math.abs(pin.y - junc.position.y) < 1e-4) {
                            excludeIds.add(comp.id);
                        }
                    }
                }
            }
        }
        if (conn.target.kind === "junction") {
            const jId = conn.target.junction_id;
            const junc = circuit.junctions.find((j) => j.id === jId);
            if (junc?.position) {
                for (const comp of circuit.components) {
                    if (comp.type === "ground" && comp.visual?.position) {
                        const rot = comp.visual.rotation ?? 0;
                        const pin = getTerminalPositions("ground", comp.visual.position, rot)[0];
                        if (pin && Math.abs(pin.x - junc.position.x) < 1e-4 && Math.abs(pin.y - junc.position.y) < 1e-4) {
                            excludeIds.add(comp.id);
                        }
                    }
                }
            }
        }

        const activeObstacles = allObstacles.filter((box) => !excludeIds.has(box.componentId ?? box.id));

        const waypoints = conn.waypoints ?? [];
        let result: OrthogonalRoutingResult;
        if (waypoints.length > 0) {
            result = routeOrthogonalThroughWaypoints(
                sourceInfo.position,
                waypoints,
                targetInfo.position,
                sourceInfo.handlePosition,
                targetInfo.handlePosition,
                activeObstacles,
            );
        } else {
            result = routeOrthogonalConnection(
                sourceInfo.position,
                targetInfo.position,
                sourceInfo.handlePosition,
                targetInfo.handlePosition,
                activeObstacles,
            );
        }

        routingMap.set(conn.id, result);

        if (result.status === "unroutable") {
            unroutableConnectionIds.add(conn.id);
        } else {
            const segs = decomposePathPointsToStraightSegments(result.points, conn.id);
            allStraightSegments.push(...segs);
        }
    }

    return {
        routingMap,
        unroutableConnectionIds,
        allStraightSegments,
    };
}

/**
 * Computes all straight segments for a single connection, honoring strictly orthogonal EDA routing.
 */
export function getSegmentsForConnection(
    conn: WireConnection,
    circuit: CircuitDocument,
): StraightSegment[] {
    const routing = computeCircuitRouting(circuit);
    const res = routing.routingMap.get(conn.id);
    if (!res || res.status === "unroutable") return [];
    return decomposePathPointsToStraightSegments(res.points, conn.id);
}

export function getAllStraightSegments(circuit: CircuitDocument): StraightSegment[] {
    return computeCircuitRouting(circuit).allStraightSegments;
}

/**
 * Finds all valid visual crossings between wires in the circuit document.
 * A bridge is created where a horizontal wire crosses a vertical wire without sharing
 * a local junction dot or component terminal.
 */
export function findWireCrossings(
    circuit: CircuitDocument,
    selectedEdgeIds: ReadonlySet<string> = new Set(),
    straightSegments?: StraightSegment[],
): CrossingBridge[] {
    // 1. Gather all straight segments grouped by orientation
    const horizontalSegments: StraightSegment[] = [];
    const verticalSegments: StraightSegment[] = [];

    const segsToUse = straightSegments ?? getAllStraightSegments(circuit);
    for (const seg of segsToUse) {
        if (seg.orientation === "horizontal") {
            horizontalSegments.push(seg);
        } else {
            verticalSegments.push(seg);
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
            if (isNearExcludedPoint(crossX, crossY, 8)) {
                continue;
            }

            const key = `${hSeg.connectionId}__${vSeg.connectionId}__${crossX}__${crossY}`;
            if (seenCrossings.has(key)) continue;
            seenCrossings.add(key);

            const r = BRIDGE_RADIUS;
            const startX = crossX - r;
            const endX = crossX + r;
            const isSelected = selectedEdgeIds.has(hSeg.connectionId);
            const verticalBreak = r - 1; // 5px interruption along the crossed vertical wire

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
                maskPath: `M ${startX} ${crossY} L ${endX} ${crossY} M ${crossX} ${crossY - verticalBreak} L ${crossX} ${crossY + verticalBreak}`,
                arcPath: `M ${startX} ${crossY} A ${r} ${r} 0 0 0 ${endX} ${crossY}`,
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

