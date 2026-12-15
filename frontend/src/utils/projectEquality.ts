/**
 * Pure structural equality and change detection for CircuitDocument and PresentationMetadata.
 *
 * Used by project synchronization and autosave lifecycle to ensure that:
 * 1. Unchanged remote project hydration does not trigger false local edits or PUT requests.
 * 2. Genuine local edits (component position, parameters, wiring, analysis mode, groups)
 *    are reliably detected and dispatched.
 */

import type { CircuitComponent, CircuitDocument, EndpointRef, Junction, WireConnection } from "../types/circuit";
import type { CircuitGroup } from "../types/project";

function isPrimitiveEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === "number" && typeof b === "number") {
    if (Number.isNaN(a) && Number.isNaN(b)) return true;
    return Math.abs(a - b) < 1e-9;
  }
  return false;
}

function areRecordValuesEqual(
  a: Record<string, unknown> | undefined | null,
  b: Record<string, unknown> | undefined | null
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;

  for (const key of keysA) {
    if (!(key in b)) return false;
    const valA = a[key];
    const valB = b[key];

    if (typeof valA === "object" && valA !== null && typeof valB === "object" && valB !== null) {
      if (!areRecordValuesEqual(valA as Record<string, unknown>, valB as Record<string, unknown>)) {
        return false;
      }
    } else if (!isPrimitiveEqual(valA, valB)) {
      return false;
    }
  }

  return true;
}

export function areEndpointsEqual(a: EndpointRef, b: EndpointRef): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "terminal" && b.kind === "terminal") {
    return a.component_id === b.component_id && a.terminal_id === b.terminal_id;
  }
  if (a.kind === "junction" && b.kind === "junction") {
    return a.junction_id === b.junction_id;
  }
  return false;
}

export function areComponentsEqual(a: CircuitComponent[], b: CircuitComponent[]): boolean {
  if (a.length !== b.length) return false;

  // Key by ID for order-independent comparison
  const mapB = new Map<string, CircuitComponent>();
  for (const comp of b) {
    mapB.set(comp.id, comp);
  }

  for (const compA of a) {
    const compB = mapB.get(compA.id);
    if (!compB) return false;

    if (compA.type !== compB.type) return false;
    if (compA.designator !== compB.designator) return false;

    // Visual position, rotation, label_visible (with null/undefined checks)
    const visA = compA.visual;
    const visB = compB.visual;
    if (!visA && !visB) {
      // Both nullish
    } else if (!visA || !visB) {
      return false;
    } else {
      if (!isPrimitiveEqual(visA.position.x, visB.position.x)) return false;
      if (!isPrimitiveEqual(visA.position.y, visB.position.y)) return false;
      if (!isPrimitiveEqual(visA.rotation, visB.rotation)) return false;
      if (visA.label_visible !== visB.label_visible) return false;
    }

    // Parameters
    if (!areRecordValuesEqual(compA.parameters as unknown as Record<string, unknown>, compB.parameters as unknown as Record<string, unknown>)) {
      return false;
    }

    // Terminals
    if (compA.terminals.length !== compB.terminals.length) return false;
    for (let i = 0; i < compA.terminals.length; i++) {
      const tA = compA.terminals[i];
      const tB = compB.terminals[i];
      if (tA.id !== tB.id || tA.name !== tB.name || tA.order !== tB.order) {
        return false;
      }
    }
  }

  return true;
}

export function areConnectionsEqual(a: WireConnection[], b: WireConnection[]): boolean {
  if (a.length !== b.length) return false;

  const mapB = new Map<string, WireConnection>();
  for (const conn of b) {
    mapB.set(conn.id, conn);
  }

  for (const connA of a) {
    const connB = mapB.get(connA.id);
    if (!connB) return false;

    // Source and Target endpoints
    if (!areEndpointsEqual(connA.source, connB.source)) return false;
    if (!areEndpointsEqual(connA.target, connB.target)) return false;

    // Waypoints
    const wpA = connA.waypoints ?? [];
    const wpB = connB.waypoints ?? [];
    if (wpA.length !== wpB.length) return false;
    for (let i = 0; i < wpA.length; i++) {
      if (!isPrimitiveEqual(wpA[i].x, wpB[i].x) || !isPrimitiveEqual(wpA[i].y, wpB[i].y)) {
        return false;
      }
    }
  }

  return true;
}

export function areJunctionsEqual(a: Junction[], b: Junction[]): boolean {
  if (a.length !== b.length) return false;

  const mapB = new Map<string, Junction>();
  for (const j of b) {
    mapB.set(j.id, j);
  }

  for (const jA of a) {
    const jB = mapB.get(jA.id);
    if (!jB) return false;

    const posA = jA.position;
    const posB = jB.position;
    if (!posA && !posB) {
      // Both null
    } else if (!posA || !posB) {
      return false;
    } else {
      if (!isPrimitiveEqual(posA.x, posB.x) || !isPrimitiveEqual(posA.y, posB.y)) {
        return false;
      }
    }
  }

  return true;
}

export function areGroupsEqual(a: CircuitGroup[] | undefined, b: CircuitGroup[] | undefined): boolean {
  const groupsA = a ?? [];
  const groupsB = b ?? [];
  if (groupsA.length !== groupsB.length) return false;

  const mapB = new Map<string, CircuitGroup>();
  for (const g of groupsB) {
    mapB.set(g.id, g);
  }

  for (const gA of groupsA) {
    const gB = mapB.get(gA.id);
    if (!gB) return false;
    if (gA.name !== gB.name) return false;

    if (gA.memberIds.length !== gB.memberIds.length) return false;
    const sortedA = [...gA.memberIds].sort();
    const sortedB = [...gB.memberIds].sort();
    for (let i = 0; i < sortedA.length; i++) {
      if (sortedA[i] !== sortedB[i]) return false;
    }
  }

  return true;
}

export function areAnalysisConfigsEqual(
  a: CircuitDocument["analysis"],
  b: CircuitDocument["analysis"]
): boolean {
  if (a.mode !== b.mode) return false;
  if (!isPrimitiveEqual(a.ac_frequency_hz, b.ac_frequency_hz)) return false;
  if (!isPrimitiveEqual(a.t_stop_s, b.t_stop_s)) return false;
  if (!isPrimitiveEqual(a.t_step_s, b.t_step_s)) return false;
  return true;
}

/**
 * High-level check verifying whether a circuit and presentation state matches an existing document.
 */
export function isCircuitAndPresentationEqual(
  circuitA: CircuitDocument,
  groupsA: CircuitGroup[] | undefined,
  circuitB: CircuitDocument,
  groupsB: CircuitGroup[] | undefined
): boolean {
  if (!areAnalysisConfigsEqual(circuitA.analysis, circuitB.analysis)) {
    return false;
  }

  if (!areComponentsEqual(circuitA.components, circuitB.components)) {
    return false;
  }

  if (!areConnectionsEqual(circuitA.connections, circuitB.connections)) {
    return false;
  }

  if (!areJunctionsEqual(circuitA.junctions, circuitB.junctions)) {
    return false;
  }

  if (!areGroupsEqual(groupsA, groupsB)) {
    return false;
  }

  return true;
}
