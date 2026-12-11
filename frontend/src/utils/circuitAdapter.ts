import type { Edge, Node } from "@xyflow/react";
import { computeLabelSide, type LabelBox, type Segment } from "./labelPlacement";
import type {
  AnalysisConfig,
  BackendAnalysisMode,
  BackendComponentType,
  CircuitComponent,
  CircuitDocument,
  EndpointRef,
  Junction,
  Position,
  WireConnection,
} from "../types/circuit";
import type {
  AnalysisMode,
  ComponentParameters,
  ComponentType,
} from "../types/workspace";
import {
  distanceSquaredToSegment,
  rotatePoint2D,
  SCHEMATIC_GRID_SIZE,
} from "./canvasGeometry";
import type { OrthogonalRoutingResult } from "./wireGeometry";

const CATALOG_TO_BACKEND: Record<ComponentType, BackendComponentType> = {
  RESISTOR: "resistor",
  CAPACITOR: "capacitor",
  INDUCTOR: "inductor",
  DC_VOLTAGE_SOURCE: "dc_voltage_source",
  AC_VOLTAGE_SOURCE: "ac_voltage_source",
  DC_CURRENT_SOURCE: "dc_current_source",
  AC_CURRENT_SOURCE: "ac_current_source",
  SWITCH: "switch",
  GROUND: "ground",
};

const BACKEND_TO_CATALOG: Record<BackendComponentType, ComponentType> = {
  resistor: "RESISTOR",
  capacitor: "CAPACITOR",
  inductor: "INDUCTOR",
  dc_voltage_source: "DC_VOLTAGE_SOURCE",
  ac_voltage_source: "AC_VOLTAGE_SOURCE",
  dc_current_source: "DC_CURRENT_SOURCE",
  ac_current_source: "AC_CURRENT_SOURCE",
  switch: "SWITCH",
  ground: "GROUND",
};

const PREFIX_MAP: Record<BackendComponentType, string> = {
  resistor: "R",
  capacitor: "C",
  inductor: "L",
  dc_voltage_source: "V",
  ac_voltage_source: "VAC",
  dc_current_source: "I",
  ac_current_source: "IAC",
  switch: "SW",
  ground: "GND",
};

const UNIT_MULTIPLIER: Record<string, number> = {
  "pF": 1e-12,
  "nF": 1e-9,
  "µF": 1e-6,
  "uF": 1e-6,
  "mF": 1e-3,
  "F": 1,
  "µH": 1e-6,
  "uH": 1e-6,
  "mH": 1e-3,
  "H": 1,
  "Ω": 1,
  "kΩ": 1e3,
  "MΩ": 1e6,
  "mV": 1e-3,
  "V": 1,
  "kV": 1e3,
  "mA": 1e-3,
  "A": 1,
  "Hz": 1,
  "kHz": 1e3,
  "MHz": 1e6,
};

export function toCatalogType(t: BackendComponentType): ComponentType {
  return BACKEND_TO_CATALOG[t];
}

export function toBackendType(t: ComponentType): BackendComponentType {
  return CATALOG_TO_BACKEND[t];
}

export function toBackendAnalysisMode(mode: AnalysisMode): BackendAnalysisMode {
  if (mode === "DC") return "dc";
  if (mode === "AC") return "ac";
  if (mode === "Transient") return "transient";
  return "dc";
}

export function createEmptyCircuitDocument(name = "Untitled Circuit"): CircuitDocument {
  return {
    schema_version: "1.0",
    circuit_id: `circuit_${Date.now().toString(36)}`,
    metadata: { name, description: null },
    components: [],
    connections: [],
    junctions: [],
    analysis: {
      mode: "dc",
      ac_frequency_hz: null,
      t_stop_s: null,
      t_step_s: null,
    },
  };
}

export function generateEntityId(
  prefix: "comp" | "junc" | "wire",
  discriminator?: string,
  existingIds?: ReadonlySet<string>,
): string {
  let candidate: string;
  do {
    const rand = Math.random().toString(36).slice(2, 8);
    const ts = Date.now().toString(36);
    candidate = discriminator
      ? `${prefix}_${discriminator}_${rand}`
      : `${prefix}_${ts}_${rand}`;
  } while (existingIds && existingIds.has(candidate));
  return candidate;
}

export function nextUniqueDesignator(
  type: BackendComponentType,
  existing: CircuitComponent[],
): string {
  const prefix = PREFIX_MAP[type];
  const used = new Set(existing.map((c) => c.designator));
  let idx = 1;
  while (used.has(`${prefix}${idx}`)) {
    idx += 1;
  }
  return `${prefix}${idx}`;
}

/**
 * Evaluates whether two AC frequencies are effectively equal according to the unified relative/absolute tolerance policy:
 * abs(f1 - f2) <= max(1e-6, 1e-6 * max(abs(f1), abs(f2)))
 */
export function areFrequenciesEqual(f1: number, f2: number): boolean {
  if (!Number.isFinite(f1) || !Number.isFinite(f2)) return false;
  const diff = Math.abs(f1 - f2);
  const tol = Math.max(1e-6, 1e-6 * Math.max(Math.abs(f1), Math.abs(f2)));
  return diff <= tol;
}

export function createDefaultComponent(
  catalogType: ComponentType,
  position: Position,
  existing: CircuitComponent[],
  idOverride?: string,
  rotation = 0,
  analysisContext?: AnalysisConfig | null,
): CircuitComponent {
  const bType = CATALOG_TO_BACKEND[catalogType];
  const designator = nextUniqueDesignator(bType, existing);
  const id = idOverride ?? `comp_${designator.toLowerCase()}_${Math.random().toString(36).slice(2, 7)}`;
  const visual = { position, rotation, label_visible: true };

  if (bType === "ground") {
    return {
      id,
      designator,
      type: "ground",
      parameters: {},
      terminals: [{ id: `${id}_gnd`, name: "gnd", order: 0 }],
      visual,
    };
  }

  const twoTerms = [
    { id: `${id}_1`, name: bType.includes("voltage") ? "pos" : "1", order: 0 },
    { id: `${id}_2`, name: bType.includes("voltage") ? "neg" : "2", order: 1 },
  ];

  const initialAcFreq =
    analysisContext &&
    analysisContext.mode === "ac" &&
    typeof analysisContext.ac_frequency_hz === "number" &&
    Number.isFinite(analysisContext.ac_frequency_hz) &&
    analysisContext.ac_frequency_hz > 0
      ? analysisContext.ac_frequency_hz
      : 1000;

  switch (bType) {
    case "resistor":
      return { id, designator, type: "resistor", parameters: { resistance: 1000 }, terminals: twoTerms, visual };
    case "capacitor":
      return { id, designator, type: "capacitor", parameters: { capacitance: 1e-6, initial_voltage: 0 }, terminals: twoTerms, visual };
    case "inductor":
      return { id, designator, type: "inductor", parameters: { inductance: 1e-3, initial_current: 0 }, terminals: twoTerms, visual };
    case "dc_voltage_source":
      return { id, designator, type: "dc_voltage_source", parameters: { voltage: 5 }, terminals: twoTerms, visual };
    case "ac_voltage_source":
      return { id, designator, type: "ac_voltage_source", parameters: { amplitude: 5, frequency: initialAcFreq, phase_deg: 0, dc_offset: 0 }, terminals: twoTerms, visual };
    case "dc_current_source":
      return { id, designator, type: "dc_current_source", parameters: { current: 0.01 }, terminals: twoTerms, visual };
    case "ac_current_source":
      return { id, designator, type: "ac_current_source", parameters: { amplitude: 0.01, frequency: initialAcFreq, phase_deg: 0, dc_offset: 0 }, terminals: twoTerms, visual };
    case "switch":
      return { id, designator, type: "switch", parameters: { initial_state: "open", events: [] }, terminals: twoTerms, visual };
  }
}

export function componentToDisplayParams(comp: CircuitComponent): ComponentParameters {
  switch (comp.type) {
    case "resistor":
      return { value: comp.parameters.resistance, unit: "Ω" };
    case "capacitor":
      return { value: comp.parameters.capacitance * 1e6, unit: "µF" };
    case "inductor":
      return { value: comp.parameters.inductance * 1e3, unit: "mH" };
    case "dc_voltage_source":
      return { value: comp.parameters.voltage, unit: "V" };
    case "dc_current_source":
      return { value: comp.parameters.current, unit: "A" };
    case "ac_voltage_source":
      return {
        value: comp.parameters.amplitude,
        unit: "V",
        secondaryValue: comp.parameters.frequency,
        secondaryUnit: "Hz",
        phase: comp.parameters.phase_deg,
      };
    case "ac_current_source":
      return {
        value: comp.parameters.amplitude,
        unit: "A",
        secondaryValue: comp.parameters.frequency,
        secondaryUnit: "Hz",
        phase: comp.parameters.phase_deg,
      };
    case "ground":
      return { value: 0, unit: "V" };
    case "switch":
      return {
        value: comp.parameters.initial_state === "closed" ? 1 : 0,
        unit: "",
        switchEvents: comp.parameters.events ?? [],
      };
  }
}

export function applyDisplayParamsToComponent(
  comp: CircuitComponent,
  display: ComponentParameters,
): CircuitComponent {
  const mult = UNIT_MULTIPLIER[display.unit] ?? 1;
  const siVal = display.value * mult;
  const freqMult = UNIT_MULTIPLIER[display.secondaryUnit ?? "Hz"] ?? 1;
  const siFreq = (display.secondaryValue ?? 1000) * freqMult;

  switch (comp.type) {
    case "resistor":
      return { ...comp, parameters: { resistance: Math.max(1e-12, siVal) } };
    case "capacitor":
      return { ...comp, parameters: { ...comp.parameters, capacitance: Math.max(1e-15, siVal) } };
    case "inductor":
      return { ...comp, parameters: { ...comp.parameters, inductance: Math.max(1e-15, siVal) } };
    case "dc_voltage_source":
      return { ...comp, parameters: { voltage: siVal } };
    case "dc_current_source":
      return { ...comp, parameters: { current: siVal } };
    case "ac_voltage_source":
      return {
        ...comp,
        parameters: {
          ...comp.parameters,
          amplitude: Math.max(0, siVal),
          frequency: Math.max(1e-9, siFreq),
          phase_deg: display.phase ?? 0,
        },
      };
    case "ac_current_source":
      return {
        ...comp,
        parameters: {
          ...comp.parameters,
          amplitude: Math.max(0, siVal),
          frequency: Math.max(1e-9, siFreq),
          phase_deg: display.phase ?? 0,
        },
      };
    case "ground":
      return comp;
    case "switch":
      return {
        ...comp,
        parameters: {
          ...comp.parameters,
          initial_state: display.value > 0.5 ? "closed" : "open",
          events: display.switchEvents ?? comp.parameters.events ?? [],
        },
      };
  }
}

export function projectCircuitToReactFlow(
  doc: CircuitDocument,
  selectedNodeIds: ReadonlySet<string> | string | null,
  selectedEdgeIds: ReadonlySet<string> | string | null,
  routingMap?: Map<string, OrthogonalRoutingResult>,
): { nodes: Node[]; edges: Edge[] } {
  const nodeSelectionSet: ReadonlySet<string> =
    selectedNodeIds instanceof Set
      ? selectedNodeIds
      : typeof selectedNodeIds === "string"
      ? new Set([selectedNodeIds])
      : new Set();

  const edgeSelectionSet: ReadonlySet<string> =
    selectedEdgeIds instanceof Set
      ? selectedEdgeIds
      : typeof selectedEdgeIds === "string"
      ? new Set([selectedEdgeIds])
      : new Set();

  const wireSegments: Segment[] = [];
  for (const conn of doc.connections) {
    const getPos = (ref: typeof conn.source): Position | null => {
      if (ref.kind === "junction") {
        return doc.junctions.find((j) => j.id === ref.junction_id)?.position ?? null;
      }
      const comp = doc.components.find((c) => c.id === ref.component_id);
      if (!comp || !comp.visual) return null;
      const idx = comp.terminals.findIndex((t) => t.id === ref.terminal_id);
      const terms = getTerminalPositions(comp.type, comp.visual.position, comp.visual.rotation);
      return terms[idx >= 0 ? idx : 0] ?? comp.visual.position;
    };
    const p1 = getPos(conn.source);
    const p2 = getPos(conn.target);
    if (p1 && p2) {
      wireSegments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    }
  }

  const occupiedLabels: LabelBox[] = [];
  const compNodes: Node[] = doc.components.map((comp) => {
    const { side, box } = computeLabelSide(comp, wireSegments, occupiedLabels);
    occupiedLabels.push(box);
    return {
      id: comp.id,
      type: "circuitComponent",
      position: comp.visual?.position ?? { x: 0, y: 0 },
      selected: nodeSelectionSet.has(comp.id),
      data: { component: comp, labelSide: side },
    };
  });

  const juncNodes: Node[] = doc.junctions.map((junc) => ({
    id: junc.id,
    type: "circuitJunction",
    position: junc.position ?? { x: 0, y: 0 },
    selected: nodeSelectionSet.has(junc.id),
    data: { junction: junc },
  }));

  const edges: Edge[] = doc.connections.map((conn) => {
    const source = conn.source.kind === "terminal" ? conn.source.component_id : conn.source.junction_id;
    const sourceHandle = conn.source.kind === "terminal" ? conn.source.terminal_id : "junc";
    const target = conn.target.kind === "terminal" ? conn.target.component_id : conn.target.junction_id;
    const targetHandle = conn.target.kind === "terminal" ? conn.target.terminal_id : "junc";

    return {
      id: conn.id,
      type: "circuitWire",
      source,
      sourceHandle,
      target,
      targetHandle,
      selected: edgeSelectionSet.has(conn.id),
      data: {
        connection: conn,
        circuit: doc,
        routingResult: routingMap?.get(conn.id),
      },
    };
  });

  return { nodes: [...compNodes, ...juncNodes], edges };
}

export function snapToGrid(pos: Position, gridSize = SCHEMATIC_GRID_SIZE): Position {
  return {
    x: Math.round(pos.x / gridSize) * gridSize,
    y: Math.round(pos.y / gridSize) * gridSize,
  };
}

/**
 * Terminal offsets relative to the component centre at 0 degrees.
 *
 * These mirror the lead tips authored in `SchematicSymbols.tsx`: a
 * two-terminal symbol is drawn in an 80x40 viewBox with leads at (0,20) and
 * (80,20), and ground is drawn in a 40x40 viewBox with its lead at (20,0).
 */
function getBaseTerminalOffsets(type: BackendComponentType): Position[] {
  if (type === "ground") {
    return [{ x: 0, y: -20 }];
  }
  return [
    { x: -40, y: 0 },
    { x: 40, y: 0 },
  ];
}

export function getTerminalOffsets(
  type: BackendComponentType,
  rotation: number,
): Position[] {
  return getBaseTerminalOffsets(type).map((offset) => rotatePoint2D(offset, rotation));
}

/**
 * Outer node dimensions for the current rotation.
 *
 * Rotating an 80x40 two-terminal component by 90/270 degrees produces a
 * 40x80 footprint. Swapping the measured box keeps the React Flow handles on
 * the rotated lead tips instead of leaving a 20px gap (the old fixed 80x40 box
 * placed top/bottom handles only 20px from the centre while the rotated leads
 * extended 40px from the centre).
 */
export function getComponentDimensions(
  type: BackendComponentType,
  rotation = 0,
): {
  width: number;
  height: number;
} {
  const base = type === "ground" ? { width: 40, height: 40 } : { width: 80, height: 40 };
  const norm = ((rotation % 360) + 360) % 360;
  if (type !== "ground" && (norm === 90 || norm === 270)) {
    return { width: base.height, height: base.width };
  }
  return base;
}

export function getTerminalPositions(
  type: BackendComponentType,
  center: Position,
  rotation: number,
): Position[] {
  return getTerminalOffsets(type, rotation).map((offset) => ({
    x: center.x + offset.x,
    y: center.y + offset.y,
  }));
}

/** Resolve the current flow-space position of a wire endpoint. */
export function getEndpointPosition(
  doc: CircuitDocument,
  endpoint: EndpointRef,
): Position | null {
  if (endpoint.kind === "junction") {
    const junction = doc.junctions.find((item) => item.id === endpoint.junction_id);
    return junction?.position ? { ...junction.position } : null;
  }

  const component = doc.components.find((item) => item.id === endpoint.component_id);
  if (!component) return null;
  const terminalIndex = component.terminals.findIndex(
    (terminal) => terminal.id === endpoint.terminal_id,
  );
  if (terminalIndex < 0) return null;

  return (
    getTerminalPositions(
      component.type,
      component.visual?.position ?? { x: 0, y: 0 },
      component.visual?.rotation ?? 0,
    )[terminalIndex] ?? null
  );
}

/**
 * Split a wire at the supplied position and move the connection through a new
 * junction.
 *
 * The original wire id is retained by the first segment so existing identity
 * is preserved; the second segment receives a deterministic `__b` suffix.
 * Waypoints are partitioned by the route segment closest to the insertion
 * position, preserving their order without inventing or dropping any.
 */
export function splitWireAtJunction(
  doc: CircuitDocument,
  connectionId: string,
  position: Position,
  junctionId: string,
): CircuitDocument | null {
  const wire = doc.connections.find((item) => item.id === connectionId);
  if (!wire) return null;

  const sourcePoint = getEndpointPosition(doc, wire.source);
  const targetPoint = getEndpointPosition(doc, wire.target);

  let splitIndex = Math.ceil(wire.waypoints.length / 2);
  if (sourcePoint && targetPoint) {
    const route = [sourcePoint, ...wire.waypoints, targetPoint];
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < route.length - 1; i += 1) {
      const distance = distanceSquaredToSegment(position, route[i], route[i + 1]);
      if (distance < bestDistance) {
        bestDistance = distance;
        splitIndex = i;
      }
    }
  }

  splitIndex = Math.max(0, Math.min(wire.waypoints.length, splitIndex));

  const junctionRef: EndpointRef = { kind: "junction", junction_id: junctionId };
  const existingIds = new Set(doc.connections.map((item) => item.id));
  const baseSecondId = `${wire.id}__b`;
  let secondId = baseSecondId;
  let suffix = 2;
  while (existingIds.has(secondId)) {
    secondId = `${baseSecondId}${suffix}`;
    suffix += 1;
  }

  const firstWire: WireConnection = {
    ...wire,
    id: wire.id,
    source: wire.source,
    target: junctionRef,
    waypoints: wire.waypoints.slice(0, splitIndex),
  };
  const secondWire: WireConnection = {
    ...wire,
    id: secondId,
    source: junctionRef,
    target: wire.target,
    waypoints: wire.waypoints.slice(splitIndex),
  };
  const junction: Junction = { id: junctionId, position };

  return {
    ...doc,
    junctions: [...doc.junctions, junction],
    connections: doc.connections.flatMap((item) =>
      item.id === connectionId ? [firstWire, secondWire] : [item],
    ),
  };
}

/**
 * Splits an existing wire at position with a new junction, and connects newEndpoint
 * to the junction with a new branch wire.
 */
export function splitWireAndAttachEndpoint(
  doc: CircuitDocument,
  connectionId: string,
  position: Position,
  newEndpoint: EndpointRef,
  junctionIdOverride?: string,
  branchWireIdOverride?: string,
): { doc: CircuitDocument; junctionId: string; branchWireId: string } | null {
  const junctionId =
    junctionIdOverride ??
    generateEntityId("junc", undefined, new Set(doc.junctions.map((j) => j.id)));

  const splitDoc = splitWireAtJunction(doc, connectionId, position, junctionId);
  if (!splitDoc) return null;

  const branchWireId =
    branchWireIdOverride ??
    generateEntityId("wire", undefined, new Set(splitDoc.connections.map((c) => c.id)));

  const branchWire: WireConnection = {
    id: branchWireId,
    source: { kind: "junction", junction_id: junctionId },
    target: newEndpoint,
    waypoints: [],
  };

  return {
    doc: {
      ...splitDoc,
      connections: [...splitDoc.connections, branchWire],
    },
    junctionId,
    branchWireId,
  };
}


export function snapComponentCenterForTerminals(
  type: BackendComponentType,
  center: Position,
  rotation: number,
  gridSize = SCHEMATIC_GRID_SIZE,
): Position {
  if (type === "ground") {
    // For ground, anchor its pin directly to the nearest grid coordinate
    const pinOffset = getTerminalOffsets("ground", rotation)[0] ?? { x: 0, y: -20 };
    const rawPin = { x: center.x + pinOffset.x, y: center.y + pinOffset.y };
    const snappedPin = snapToGrid(rawPin, gridSize);
    return {
      x: snappedPin.x - pinOffset.x,
      y: snappedPin.y - pinOffset.y,
    };
  }
  const t0 = getTerminalPositions(type, center, rotation)[0];
  const t0Snapped = snapToGrid(t0, gridSize);
  return {
    x: center.x + (t0Snapped.x - t0.x),
    y: center.y + (t0Snapped.y - t0.y),
  };
}
