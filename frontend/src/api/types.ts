import type {
  AnalysisConfig,
  BackendAnalysisMode,
  CircuitDocument,
} from "../types/circuit";

/**
 * Supported backend simulation engines.
 * "mna" is the primary mathematical solver; "ngspice" is for independent verification.
 */
export type SimulationEngine = "mna" | "ngspice";

/**
 * Request payload for POST /api/v1/circuits/simulate
 */
export interface SimulateCircuitRequest {
  circuit: CircuitDocument;
  analysis: AnalysisConfig;
  engine?: SimulationEngine | string;
}

/**
 * Request payload for POST /api/v1/circuits/validate
 */
export interface ValidateCircuitRequest {
  circuit: CircuitDocument;
}

/**
 * Field-level or contextual error detail returned by the backend.
 */
export interface ApiErrorDetail {
  field?: string | null;
  message: string;
  type?: string | null;
}

/**
 * Standard backend error body envelope.
 */
export interface ApiErrorBody {
  code: string;
  message: string;
  severity?: "warning" | "error" | "critical";
  request_id?: string | null;
  suggestion?: string | null;
  details?: ApiErrorDetail[];
}

/**
 * Standard HTTP error envelope from FastAPI exception handlers.
 */
export interface ApiErrorResponse {
  error: ApiErrorBody;
}

/**
 * Successful or failed simulation response returned by POST /api/v1/circuits/simulate.
 * Compatible with RawSimulationResponse in measurements.ts.
 */
export interface SimulationResponse {
  run_id: string;
  project_id: string | null;
  revision: number | null;
  mode: BackendAnalysisMode;
  status: "completed" | "failed";
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  verification: Record<string, unknown> | null;
  created_at: string;
}

/**
 * Individual validation diagnostic returned by POST /api/v1/circuits/validate.
 */
export interface ValidationDiagnosticItem {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  component_ids: string[];
  node_ids: string[];
  metadata?: Record<string, unknown>;
}

/**
 * Readiness flags for different analysis modes.
 */
export interface ValidationReadiness {
  dc: boolean;
  ac: boolean;
  transient: boolean;
}

/**
 * Response returned by POST /api/v1/circuits/validate.
 */
export interface ValidationResponse {
  circuit_id: string;
  is_valid: boolean;
  readiness: ValidationReadiness;
  diagnostics: ValidationDiagnosticItem[];
}

/**
 * Options for calling simulateCircuit.
 */
export interface SimulateCircuitOptions {
  circuit: CircuitDocument;
  analysis?: AnalysisConfig;
  engine?: SimulationEngine | string;
  signal?: AbortSignal;
}

/**
 * Options for calling validateCircuit.
 */
export interface ValidateCircuitOptions {
  circuit: CircuitDocument;
  signal?: AbortSignal;
}
