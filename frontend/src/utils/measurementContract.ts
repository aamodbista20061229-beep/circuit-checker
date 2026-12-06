/**
 * Pure parsers, fingerprinting, staleness checks, and lookups for the
 * backend-authoritative measurement contract.
 *
 * Nothing here reconstructs connectivity or recomputes simulation values.
 */

import type { CircuitDocument, EndpointRef } from "../types/circuit";
import type {
  ComplexMeasurement,
  ConnectivityMap,
  ConnectivityNode,
  ConnectivityTerminal,
  MeasurementSnapshot,
  MeasurementValue,
  RawSimulationResponse,
  WaveformMeasurement,
} from "../types/measurements";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function parseConnectivityNode(
  nodeId: string,
  value: unknown,
): ConnectivityNode | null {
  if (!isRecord(value)) return null;
  if (
    value.id !== nodeId ||
    typeof value.is_ground !== "boolean" ||
    typeof value.anchor !== "string" ||
    !Array.isArray(value.terminals) ||
    !Array.isArray(value.junction_ids)
  ) {
    return null;
  }

  const terminals: ConnectivityTerminal[] = [];
  for (const raw of value.terminals) {
    if (
      !isRecord(raw) ||
      typeof raw.component_id !== "string" ||
      typeof raw.terminal_id !== "string"
    ) {
      return null;
    }
    terminals.push({
      component_id: raw.component_id,
      terminal_id: raw.terminal_id,
    });
  }

  const junctionIds: string[] = [];
  for (const raw of value.junction_ids) {
    if (typeof raw !== "string") return null;
    junctionIds.push(raw);
  }

  return {
    id: nodeId,
    is_ground: value.is_ground,
    anchor: value.anchor,
    terminals,
    junction_ids: junctionIds,
  };
}

function parseConnectivity(value: unknown): ConnectivityMap | null {
  if (
    !isRecord(value) ||
    !isRecord(value.nodes) ||
    !isRecord(value.terminal_nodes) ||
    !isRecord(value.junction_nodes)
  ) {
    return null;
  }

  const nodes: Record<string, ConnectivityNode> = {};
  for (const [nodeId, rawNode] of Object.entries(value.nodes)) {
    const node = parseConnectivityNode(nodeId, rawNode);
    if (!node) return null;
    nodes[nodeId] = node;
  }

  const terminalNodes: Record<string, Record<string, string>> = {};
  for (const [componentId, rawTerminals] of Object.entries(
    value.terminal_nodes,
  )) {
    if (!isRecord(rawTerminals)) return null;
    const terminals: Record<string, string> = {};
    for (const [terminalId, nodeId] of Object.entries(rawTerminals)) {
      if (typeof nodeId !== "string" || !(nodeId in nodes)) return null;
      terminals[terminalId] = nodeId;
    }
    terminalNodes[componentId] = terminals;
  }

  const junctionNodes: Record<string, string> = {};
  for (const [junctionId, nodeId] of Object.entries(value.junction_nodes)) {
    if (typeof nodeId !== "string" || !(nodeId in nodes)) return null;
    junctionNodes[junctionId] = nodeId;
  }

  return {
    nodes,
    terminal_nodes: terminalNodes,
    junction_nodes: junctionNodes,
  };
}

function terminalKey(componentId: string, terminalId: string): string {
  return `${componentId}\u0000${terminalId}`;
}

/**
 * Verify that the connectivity block is internally consistent and covers every
 * circuit terminal and junction exactly once. This is validation, not
 * reconstruction.
 */
function connectivityCoversCircuit(
  circuit: CircuitDocument,
  connectivity: ConnectivityMap,
): boolean {
  const components = new Map(
    circuit.components.map((component) => [component.id, component]),
  );
  const junctions = new Set(circuit.junctions.map((junction) => junction.id));
  const seenTerminals = new Set<string>();

  for (const node of Object.values(connectivity.nodes)) {
    for (const terminal of node.terminals) {
      const component = components.get(terminal.component_id);
      if (
        !component ||
        !component.terminals.some((item) => item.id === terminal.terminal_id)
      ) {
        return false;
      }

      const key = terminalKey(terminal.component_id, terminal.terminal_id);
      if (seenTerminals.has(key)) return false;
      seenTerminals.add(key);

      if (
        connectivity.terminal_nodes[terminal.component_id]?.[
          terminal.terminal_id
        ] !== node.id
      ) {
        return false;
      }
    }

    for (const junctionId of node.junction_ids) {
      if (!junctions.has(junctionId)) return false;
      if (connectivity.junction_nodes[junctionId] !== node.id) return false;
    }
  }

  for (const component of circuit.components) {
    for (const terminal of component.terminals) {
      if (!seenTerminals.has(terminalKey(component.id, terminal.id))) {
        return false;
      }
    }
  }

  for (const junction of circuit.junctions) {
    if (!(junction.id in connectivity.junction_nodes)) return false;
  }

  for (const [componentId, terminals] of Object.entries(
    connectivity.terminal_nodes,
  )) {
    const component = components.get(componentId);
    if (!component) return false;
    for (const terminalId of Object.keys(terminals)) {
      if (!component.terminals.some((item) => item.id === terminalId)) {
        return false;
      }
    }
  }

  for (const junctionId of Object.keys(connectivity.junction_nodes)) {
    if (!junctions.has(junctionId)) return false;
  }

  return true;
}

function parseComplex(value: unknown): ComplexMeasurement | null {
  if (
    !isRecord(value) ||
    !isFiniteNumber(value.real) ||
    !isFiniteNumber(value.imag)
  ) {
    return null;
  }
  return { real: value.real, imag: value.imag };
}

function parseWaveform(
  value: unknown,
  timePoints: number[],
): WaveformMeasurement | null {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length !== timePoints.length
  ) {
    return null;
  }

  const values: number[] = [];
  for (const item of value) {
    if (!isFiniteNumber(item)) return null;
    values.push(item);
  }

  return {
    kind: "waveform",
    timePoints: [...timePoints],
    values,
  };
}

function parseTimePoints(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const points: number[] = [];
  for (const item of value) {
    if (!isFiniteNumber(item)) return null;
    points.push(item);
  }
  return points;
}

function parseMeasurement(
  value: unknown,
  mode: MeasurementSnapshot["mode"],
  timePoints: number[],
): MeasurementValue | null {
  if (mode === "dc") {
    return isFiniteNumber(value) ? { kind: "scalar", value } : null;
  }

  if (mode === "ac") {
    const complex = parseComplex(value);
    return complex ? { kind: "phasor", value: complex } : null;
  }

  return parseWaveform(value, timePoints);
}

function parseMeasurementRecord(
  value: unknown,
  mode: MeasurementSnapshot["mode"],
  timePoints: number[],
): Record<string, MeasurementValue> | null {
  if (!isRecord(value)) return null;

  const measurements: Record<string, MeasurementValue> = {};
  for (const [key, raw] of Object.entries(value)) {
    const measurement = parseMeasurement(raw, mode, timePoints);
    if (!measurement) return null;
    measurements[key] = measurement;
  }
  return measurements;
}

function parseNodeVoltages(
  value: unknown,
  mode: MeasurementSnapshot["mode"],
  nodeIds: Set<string>,
  timePoints: number[],
): Record<string, MeasurementValue> | null {
  if (!isRecord(value) || Object.keys(value).length !== nodeIds.size) {
    return null;
  }

  const voltages: Record<string, MeasurementValue> = {};
  for (const nodeId of nodeIds) {
    if (!(nodeId in value)) return null;
    const measurement = parseMeasurement(value[nodeId], mode, timePoints);
    if (!measurement) return null;
    voltages[nodeId] = measurement;
  }
  return voltages;
}

/**
 * Convert a completed backend simulation response into a normalized snapshot.
 *
 * Returns null for failed/missing responses, circuit mismatches, malformed
 * payloads, and incomplete connectivity. No values are ever inferred.
 */
export function parseMeasurementSnapshot(
  circuit: CircuitDocument,
  response: RawSimulationResponse,
): MeasurementSnapshot | null {
  if (
    response.status !== "completed" ||
    response.result == null ||
    typeof response.run_id !== "string" ||
    response.run_id.length === 0
  ) {
    return null;
  }

  const result = response.result;
  if (!isRecord(result)) return null;
  if (
    typeof result.circuit_id !== "string" ||
    result.circuit_id !== circuit.circuit_id
  ) {
    return null;
  }

  const connectivity = parseConnectivity(result.connectivity);
  if (!connectivity || !connectivityCoversCircuit(circuit, connectivity)) {
    return null;
  }

  const mode = response.mode;
  const timePoints = mode === "transient" ? parseTimePoints(result.time_points) : [];
  if (!timePoints) return null;

  const nodeVoltages = parseNodeVoltages(
    result.node_voltages,
    mode,
    new Set(Object.keys(connectivity.nodes)),
    timePoints,
  );
  if (!nodeVoltages) return null;

  const branchCurrents = parseMeasurementRecord(
    result.branch_currents,
    mode,
    timePoints,
  );
  const componentVoltages = parseMeasurementRecord(
    result.component_voltages,
    mode,
    timePoints,
  );
  const componentPowers = parseMeasurementRecord(
    mode === "ac" ? result.complex_powers : result.component_powers,
    mode,
    timePoints,
  );

  if (!branchCurrents || !componentVoltages || !componentPowers) {
    return null;
  }

  return {
    runId: response.run_id,
    mode,
    completedAt: response.created_at ?? "",
    circuitId: circuit.circuit_id,
    circuitFingerprint: computeCircuitFingerprint(circuit),
    connectivity,
    nodeVoltages,
    branchCurrents,
    componentVoltages,
    componentPowers,
  };
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isRecord(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort(compareStrings)) {
      sorted[key] = canonicalize(value[key]);
    }
    return sorted;
  }
  return value;
}

function endpointFingerprint(endpoint: EndpointRef): string {
  return endpoint.kind === "terminal"
    ? `terminal|${endpoint.component_id}|${endpoint.terminal_id}`
    : `junction|${endpoint.junction_id}`;
}

/**
 * Deterministic fingerprint of electrical state only.
 *
 * Excluded: positions, rotation, labels, designators, terminal names,
 * wire waypoints, junction positions, metadata, and annotation preferences.
 */
export function computeCircuitFingerprint(circuit: CircuitDocument): string {
  const components = [...circuit.components]
    .sort((a, b) => compareStrings(a.id, b.id))
    .map((component) => ({
      id: component.id,
      type: component.type,
      terminals: [...component.terminals]
        .sort((a, b) => a.order - b.order || compareStrings(a.id, b.id))
        .map((terminal) => ({ id: terminal.id, order: terminal.order })),
      parameters: component.parameters,
    }));

  const connections = circuit.connections
    .map(
      (connection) =>
        [
          endpointFingerprint(connection.source),
          endpointFingerprint(connection.target),
        ] as const,
    )
    .sort(
      (a, b) =>
        compareStrings(a[0], b[0]) || compareStrings(a[1], b[1]),
    );

  const junctions = circuit.junctions
    .map((junction) => junction.id)
    .sort(compareStrings);

  return JSON.stringify(
    canonicalize({
      schema_version: circuit.schema_version,
      circuit_id: circuit.circuit_id,
      analysis: {
        mode: circuit.analysis.mode,
        ac_frequency_hz: circuit.analysis.ac_frequency_hz,
        t_stop_s: circuit.analysis.t_stop_s,
        t_step_s: circuit.analysis.t_step_s,
      },
      components,
      connections,
      junctions,
    }),
  );
}

/**
 * A snapshot is current only when it belongs to this circuit and the electrical
 * fingerprint still matches. Visual-only edits do not invalidate a snapshot.
 */
export function isMeasurementSnapshotCurrent(
  snapshot: MeasurementSnapshot,
  circuit: CircuitDocument,
): boolean {
  return (
    snapshot.circuitId === circuit.circuit_id &&
    snapshot.circuitFingerprint === computeCircuitFingerprint(circuit)
  );
}

export function getTerminalNode(
  connectivity: ConnectivityMap,
  componentId: string,
  terminalId: string,
): string | null {
  return connectivity.terminal_nodes[componentId]?.[terminalId] ?? null;
}

export function getJunctionNode(
  connectivity: ConnectivityMap,
  junctionId: string,
): string | null {
  return connectivity.junction_nodes[junctionId] ?? null;
}

export function getEndpointNode(
  connectivity: ConnectivityMap,
  endpoint: EndpointRef,
): string | null {
  return endpoint.kind === "terminal"
    ? getTerminalNode(connectivity, endpoint.component_id, endpoint.terminal_id)
    : getJunctionNode(connectivity, endpoint.junction_id);
}

export function getNodeVoltage(
  snapshot: MeasurementSnapshot,
  nodeId: string,
): MeasurementValue | null {
  return snapshot.nodeVoltages[nodeId] ?? null;
}

export function getComponentVoltage(
  snapshot: MeasurementSnapshot,
  componentId: string,
): MeasurementValue | null {
  return snapshot.componentVoltages[componentId] ?? null;
}

export function getComponentCurrent(
  snapshot: MeasurementSnapshot,
  componentId: string,
): MeasurementValue | null {
  return snapshot.branchCurrents[componentId] ?? null;
}

export function getComponentPower(
  snapshot: MeasurementSnapshot,
  componentId: string,
): MeasurementValue | null {
  return snapshot.componentPowers[componentId] ?? null;
}
