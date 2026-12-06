/**
 * Measurement data contract shared by the simulation integration (Task 14) and
 * the contextual annotation layer (Task 14B).
 *
 * The backend owns connectivity. The frontend never reconstructs electrical
 * nodes from geometry or wire endpoints.
 */

import type { BackendAnalysisMode } from "./circuit";

export interface ComplexMeasurement {
  real: number;
  imag: number;
}

export interface ConnectivityTerminal {
  component_id: string;
  terminal_id: string;
}

export interface ConnectivityNode {
  id: string;
  is_ground: boolean;
  /** Stable display anchor derived from terminals or junctions, never from the node ID. */
  anchor: string;
  terminals: ConnectivityTerminal[];
  junction_ids: string[];
}

export interface ConnectivityMap {
  nodes: Record<string, ConnectivityNode>;
  /** component_id -> terminal_id -> electrical node ID */
  terminal_nodes: Record<string, Record<string, string>>;
  /** junction_id -> electrical node ID */
  junction_nodes: Record<string, string>;
}

export interface ScalarMeasurement {
  kind: "scalar";
  value: number;
}

export interface PhasorMeasurement {
  kind: "phasor";
  value: ComplexMeasurement;
}

export interface WaveformMeasurement {
  kind: "waveform";
  timePoints: number[];
  values: number[];
}

export type MeasurementValue =
  | ScalarMeasurement
  | PhasorMeasurement
  | WaveformMeasurement;

export interface MeasurementSnapshot {
  runId: string;
  mode: BackendAnalysisMode;
  completedAt: string;
  circuitId: string;
  /** Canonical electrical fingerprint; visual-only changes do not alter it. */
  circuitFingerprint: string;
  connectivity: ConnectivityMap;
  nodeVoltages: Record<string, MeasurementValue>;
  branchCurrents: Record<string, MeasurementValue>;
  componentVoltages: Record<string, MeasurementValue>;
  componentPowers: Record<string, MeasurementValue>;
}

export interface RawDCResult {
  circuit_id: string;
  node_voltages: Record<string, number>;
  branch_currents: Record<string, number>;
  component_voltages: Record<string, number>;
  component_powers: Record<string, number>;
  connectivity: ConnectivityMap;
}

export interface RawACResult {
  circuit_id: string;
  frequency_hz: number;
  omega_rad_s: number;
  node_voltages: Record<string, ComplexMeasurement>;
  branch_currents: Record<string, ComplexMeasurement>;
  component_voltages: Record<string, ComplexMeasurement>;
  complex_powers: Record<string, ComplexMeasurement>;
  connectivity: ConnectivityMap;
}

export interface RawTransientResult {
  circuit_id: string;
  t_stop_s: number;
  t_step_s: number;
  time_points: number[];
  node_voltages: Record<string, number[]>;
  branch_currents: Record<string, number[]>;
  component_voltages: Record<string, number[]>;
  component_powers: Record<string, number[]>;
  connectivity: ConnectivityMap;
}

export type RawSimulationResult =
  | RawDCResult
  | RawACResult
  | RawTransientResult;

export interface RawSimulationResponse {
  run_id: string;
  project_id?: string;
  revision?: number;
  mode: BackendAnalysisMode;
  status: "completed" | "failed";
  result: unknown;
  error?: Record<string, unknown> | null;
  verification?: Record<string, unknown> | null;
  created_at?: string;
}
