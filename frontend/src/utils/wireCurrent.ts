/**
 * Wire-current qualification and resolution via graph-cut KCL analysis.
 *
 * An ideal wire's current is uniquely determined from component branch currents
 * if and only if:
 * 1. The wire is a topological cut edge (bridge) within its electrical net (i.e. removing
 *    the wire disconnects its endpoints into two disjoint sets S_u and S_v, ensuring
 *    there are no parallel wire loops / alternate paths).
 * 2. At least one of the two connected component sets (S_u or S_v) has all terminal
 *    branch currents known from the simulation result and contains no unmeasured/ground references
 *    that could bypass the cut.
 *
 * If these conditions hold, generalized KCL on cut S_u guarantees:
 *   I_wire (source -> target) = sum_{t in S_u} I_inj(t) = -sum_{t in S_v} I_inj(t)
 */

import type { CircuitDocument, EndpointRef } from "../types/circuit";
import type {
  MeasurementSnapshot,
  MeasurementValue,
  PhasorMeasurement,
  ScalarMeasurement,
  WaveformMeasurement,
} from "../types/measurements";

export type WireCurrentResult =
  | { status: "unique"; value: MeasurementValue }
  | { status: "ambiguous"; reason: string }
  | { status: "unavailable"; reason: string };

function endpointKey(endpoint: EndpointRef): string {
  return endpoint.kind === "terminal"
    ? `t:${endpoint.component_id}:${endpoint.terminal_id}`
    : `j:${endpoint.junction_id}`;
}

export function zeroMeasurementValue(mode: MeasurementSnapshot["mode"]): MeasurementValue {
  if (mode === "ac") {
    return { kind: "phasor", value: { real: 0, imag: 0 } } satisfies PhasorMeasurement;
  }
  if (mode === "transient") {
    return { kind: "waveform", timePoints: [0], values: [0] } satisfies WaveformMeasurement;
  }
  return { kind: "scalar", value: 0 } satisfies ScalarMeasurement;
}

export function negateMeasurementValue(val: MeasurementValue): MeasurementValue {
  if (val.kind === "scalar") {
    return { kind: "scalar", value: -val.value };
  }
  if (val.kind === "phasor") {
    return {
      kind: "phasor",
      value: { real: -val.value.real, imag: -val.value.imag },
    };
  }
  return {
    kind: "waveform",
    timePoints: val.timePoints,
    values: val.values.map((v) => -v),
  };
}

export function addMeasurementValues(
  a: MeasurementValue,
  b: MeasurementValue,
): MeasurementValue {
  if (a.kind === "scalar" && b.kind === "scalar") {
    return { kind: "scalar", value: a.value + b.value };
  }
  if (a.kind === "phasor" && b.kind === "phasor") {
    return {
      kind: "phasor",
      value: {
        real: a.value.real + b.value.real,
        imag: a.value.imag + b.value.imag,
      },
    };
  }
  if (a.kind === "waveform" && b.kind === "waveform") {
    const len = Math.min(a.values.length, b.values.length);
    const sumValues = new Array<number>(len);
    for (let i = 0; i < len; i++) {
      sumValues[i] = a.values[i] + b.values[i];
    }
    return {
      kind: "waveform",
      timePoints: a.timePoints.slice(0, len),
      values: sumValues,
    };
  }
  return a;
}

export function scaleMeasurementValue(
  val: MeasurementValue,
  factor: number,
): MeasurementValue {
  if (val.kind === "scalar") {
    return { kind: "scalar", value: val.value * factor };
  }
  if (val.kind === "phasor") {
    return {
      kind: "phasor",
      value: { real: val.value.real * factor, imag: val.value.imag * factor },
    };
  }
  return {
    kind: "waveform",
    timePoints: val.timePoints,
    values: val.values.map((v) => v * factor),
  };
}

/**
 * Derives the unique wire current through candidate connection wireId from source -> target.
 */
export function resolveUniqueWireCurrent(
  circuit: CircuitDocument,
  connectionId: string,
  snapshot: MeasurementSnapshot | null,
): WireCurrentResult {
  if (!snapshot) {
    return { status: "unavailable", reason: "No current simulation result available." };
  }

  const targetWire = circuit.connections.find((c) => c.id === connectionId);
  if (!targetWire) {
    return { status: "unavailable", reason: "Wire not found in circuit document." };
  }

  const sourceKey = endpointKey(targetWire.source);
  const targetKey = endpointKey(targetWire.target);

  // Build adjacency graph of all wires EXCEPT targetWire
  const adj = new Map<string, string[]>();

  const addEdge = (u: string, v: string) => {
    if (!adj.has(u)) adj.set(u, []);
    if (!adj.has(v)) adj.set(v, []);
    adj.get(u)!.push(v);
    adj.get(v)!.push(u);
  };

  for (const conn of circuit.connections) {
    if (conn.id === connectionId) continue;
    addEdge(endpointKey(conn.source), endpointKey(conn.target));
  }

  // 1. Bridge Check: BFS from sourceKey to see if targetKey is reachable
  const visited = new Set<string>();
  const queue: string[] = [sourceKey];
  visited.add(sourceKey);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === targetKey) {
      // Loop detected: removing targetWire did NOT disconnect sourceKey and targetKey
      return {
        status: "ambiguous",
        reason: "Wire is in a parallel loop; current distribution is not uniquely determined by KCL.",
      };
    }

    const neighbors = adj.get(curr) ?? [];
    for (const nbr of neighbors) {
      if (!visited.has(nbr)) {
        visited.add(nbr);
        queue.push(nbr);
      }
    }
  }

  // targetKey was NOT reachable, meaning targetWire IS a bridge!
  // S_u is `visited` (all endpoints connected to sourceKey when wire is removed).
  const setSu = visited;

  // Map components by ID for quick terminal lookup
  const compMap = new Map(circuit.components.map((c) => [c.id, c]));

  interface CutEvaluation {
    isUsable: boolean;
    currentSum: MeasurementValue;
    reason?: string;
  }

  const evaluateSide = (
    endpointSet: Set<string>,
    directionMultiplier: 1 | -1,
  ): CutEvaluation => {
    let currentSum = zeroMeasurementValue(snapshot.mode);
    let hasGround = false;

    for (const epStr of endpointSet) {
      if (epStr.startsWith("t:")) {
        const parts = epStr.split(":");
        const compId = parts[1];
        const termId = parts[2];

        const comp = compMap.get(compId);
        if (!comp) continue;

        if (comp.type === "ground") {
          hasGround = true;
          continue;
        }

        const branchCurrent = snapshot.branchCurrents[compId];
        if (!branchCurrent) {
          return {
            isUsable: false,
            currentSum,
            reason: `Component ${comp.designator} current is not available.`,
          };
        }

        // Terminal index:
        // By passive sign convention:
        // Index 0: current enters component (leaves net) -> injection into net is -I_comp
        // Index 1: current leaves component (enters net) -> injection into net is +I_comp
        const isTerm0 = comp.terminals[0]?.id === termId;
        const terminalInjectionSign = isTerm0 ? -1 : 1;

        // Multiply by terminal sign and directionMultiplier (positive for S_u, negative for S_v)
        const netContribution = scaleMeasurementValue(
          branchCurrent,
          terminalInjectionSign * directionMultiplier,
        );

        currentSum = addMeasurementValues(currentSum, netContribution);
      }
    }

    if (hasGround) {
      return {
        isUsable: false,
        currentSum,
        reason: "Side connects to ground reference; current can bypass via ground.",
      };
    }

    return { isUsable: true, currentSum };
  };

  // Try S_u first: I_wire = sum_{t in S_u} I_inj(t)
  const evalSu = evaluateSide(setSu, 1);
  if (evalSu.isUsable) {
    return { status: "unique", value: evalSu.currentSum };
  }

  // If S_u failed (e.g. contained ground), evaluate S_v
  // S_v is the set of endpoints reachable from targetKey
  const visitedSv = new Set<string>();
  const queueSv: string[] = [targetKey];
  visitedSv.add(targetKey);

  while (queueSv.length > 0) {
    const curr = queueSv.shift()!;
    const neighbors = adj.get(curr) ?? [];
    for (const nbr of neighbors) {
      if (!visitedSv.has(nbr)) {
        visitedSv.add(nbr);
        queueSv.push(nbr);
      }
    }
  }

  // For S_v: I_wire = - sum_{t in S_v} I_inj(t) (so directionMultiplier = -1)
  const evalSv = evaluateSide(visitedSv, -1);
  if (evalSv.isUsable) {
    return { status: "unique", value: evalSv.currentSum };
  }

  return {
    status: "ambiguous",
    reason: evalSu.reason ?? evalSv.reason ?? "Current not uniquely determinable by KCL.",
  };
}
