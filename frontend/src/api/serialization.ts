import type {
  AnalysisConfig,
  CircuitComponent,
  CircuitDocument,
  Junction,
  WireConnection,
} from "../types/circuit";
import type { SimulateCircuitOptions, SimulateCircuitRequest } from "./types";

/**
 * Cleanly serializes an AnalysisConfig according to backend requirements:
 * - DC: { mode: "dc" }
 * - AC: { mode: "ac", ac_frequency_hz: number }
 * - Transient: { mode: "transient", t_stop_s: number, t_step_s: number }
 */
export function serializeAnalysisConfig(analysis: AnalysisConfig): AnalysisConfig {
  const mode = analysis.mode;

  if (mode === "ac") {
    return {
      mode: "ac",
      ac_frequency_hz: analysis.ac_frequency_hz ?? null,
      t_stop_s: null,
      t_step_s: null,
    };
  }

  if (mode === "transient") {
    return {
      mode: "transient",
      ac_frequency_hz: null,
      t_stop_s: analysis.t_stop_s ?? null,
      t_step_s: analysis.t_step_s ?? null,
    };
  }

  return {
    mode: "dc",
    ac_frequency_hz: null,
    t_stop_s: null,
    t_step_s: null,
  };
}

/**
 * Serializes and cleans a CircuitComponent for transmission.
 * Ensures parameters and terminals match backend schema requirements.
 */
export function serializeComponent(component: CircuitComponent): CircuitComponent {
  const base = {
    id: component.id,
    designator: component.designator,
    terminals: component.terminals.map((t) => ({
      id: t.id,
      name: t.name,
      order: t.order,
    })),
    visual: component.visual
      ? {
          position: {
            x: Number(component.visual.position.x),
            y: Number(component.visual.position.y),
          },
          rotation: Number(component.visual.rotation ?? 0),
          label_visible: Boolean(component.visual.label_visible ?? true),
        }
      : null,
  };

  if (component.type === "ground") {
    return {
      ...base,
      type: "ground",
      parameters: {},
    };
  }

  return {
    ...base,
    type: component.type,
    parameters: { ...component.parameters },
  } as CircuitComponent;
}

/**
 * Serializes a WireConnection, ensuring endpoints and waypoints are well-formed.
 */
export function serializeConnection(conn: WireConnection): WireConnection {
  return {
    id: conn.id,
    source:
      conn.source.kind === "terminal"
        ? {
            kind: "terminal",
            component_id: conn.source.component_id,
            terminal_id: conn.source.terminal_id,
          }
        : {
            kind: "junction",
            junction_id: conn.source.junction_id,
          },
    target:
      conn.target.kind === "terminal"
        ? {
            kind: "terminal",
            component_id: conn.target.component_id,
            terminal_id: conn.target.terminal_id,
          }
        : {
            kind: "junction",
            junction_id: conn.target.junction_id,
          },
    waypoints: (conn.waypoints || []).map((wp) => ({
      x: Number(wp.x),
      y: Number(wp.y),
    })),
  };
}

/**
 * Serializes a Junction.
 */
export function serializeJunction(junction: Junction): Junction {
  return {
    id: junction.id,
    position: junction.position
      ? {
          x: Number(junction.position.x),
          y: Number(junction.position.y),
        }
      : null,
  };
}

/**
 * Serializes a complete CircuitDocument to conform strictly to backend/app/schemas/circuit.py.
 */
export function serializeCircuitDocument(
  circuit: CircuitDocument,
  analysisOverride?: AnalysisConfig,
): CircuitDocument {
  const activeAnalysis = serializeAnalysisConfig(
    analysisOverride ?? circuit.analysis,
  );

  return {
    schema_version: "1.0",
    circuit_id: circuit.circuit_id || "active_circuit",
    metadata: {
      name: circuit.metadata?.name?.trim() || "Untitled Circuit",
      description: circuit.metadata?.description ?? null,
    },
    components: (circuit.components || []).map(serializeComponent),
    connections: (circuit.connections || []).map(serializeConnection),
    junctions: (circuit.junctions || []).map(serializeJunction),
    analysis: activeAnalysis,
  };
}

/**
 * Builds the top-level request payload for POST /api/v1/circuits/simulate.
 * Ensures strict 1:1 parity between root payload.analysis and nested payload.circuit.analysis,
 * deterministically resolving effective analysis via (options.analysis ?? options.circuit.analysis).
 */
export function buildSimulateRequestPayload(
  options: SimulateCircuitOptions,
): SimulateCircuitRequest {
  const effectiveAnalysis = options.analysis ?? options.circuit.analysis;
  const analysis = serializeAnalysisConfig(effectiveAnalysis);
  const circuit = serializeCircuitDocument(options.circuit, analysis);

  return {
    circuit: {
      ...circuit,
      analysis,
    },
    analysis,
    engine: options.engine ?? "mna",
  };
}
