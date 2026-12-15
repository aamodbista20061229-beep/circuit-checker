import { SimulationApiError } from "./errors";
import {
  buildSimulateRequestPayload,
  serializeCircuitDocument,
} from "./serialization";
import type {
  SimulateCircuitOptions,
  SimulationResponse,
  ValidateCircuitOptions,
  ValidationResponse,
} from "./types";

const configuredBaseUrl = (
  import.meta.env.VITE_API_BASE_URL ?? ""
).replace(/\/+$/, "");

let customBaseUrl = configuredBaseUrl;
/**
 * Configure an explicit API base URL (useful for testing or external environments).
 * Defaults to "" which relies on same-origin / Vite reverse proxy.
 */
export function setApiBaseUrl(url: string): void {
  customBaseUrl = url.replace(/\/+$/, "");
}

/**
 * Get current configured API base URL.
 */
export function getApiBaseUrl(): string {
  return customBaseUrl;
}

/**
 * Executes a stateless circuit simulation using the backend MNA or ngspice solver.
 *
 * Endpoint: POST /api/v1/circuits/simulate
 *
 * @throws {SimulationApiError} On validation errors (422), singular circuit,
 *                              solver failures, network disconnect, or cancellation.
 */
export async function simulateCircuit(
  options: SimulateCircuitOptions,
): Promise<SimulationResponse> {
  const url = `${customBaseUrl}/api/v1/circuits/simulate`;
  const payload = buildSimulateRequestPayload(options);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: options.signal,
    });
  } catch (error) {
    throw SimulationApiError.fromNetworkError(error);
  }

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Non-JSON response body handled by fallback in fromApiResponse
    }
    throw SimulationApiError.fromApiResponse(response.status, body);
  }

  const data = (await response.json()) as SimulationResponse;
  return data;
}

/**
 * Validates a circuit topology and readiness without persisting or running simulation.
 *
 * Endpoint: POST /api/v1/circuits/validate
 *
 * @throws {SimulationApiError} On validation errors, network failures, or cancellation.
 */
export async function validateCircuit(
  options: ValidateCircuitOptions,
): Promise<ValidationResponse> {
  const url = `${customBaseUrl}/api/v1/circuits/validate`;
  const circuit = serializeCircuitDocument(options.circuit);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ circuit }),
      signal: options.signal,
    });
  } catch (error) {
    throw SimulationApiError.fromNetworkError(error);
  }

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Non-JSON response body handled by fallback
    }
    throw SimulationApiError.fromApiResponse(response.status, body);
  }

  const data = (await response.json()) as ValidationResponse;
  return data;
}

/**
 * Fetches a specific simulation run by ID for a project.
 *
 * Endpoint: GET /api/v1/projects/:projectId/simulations/:runId
 */
export async function getProjectSimulationRun(
  projectId: string,
  runId: string,
  signal?: AbortSignal,
): Promise<SimulationResponse> {
  const url = `${customBaseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/simulations/${encodeURIComponent(runId)}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal,
    });
  } catch (error) {
    throw SimulationApiError.fromNetworkError(error);
  }

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Non-JSON fallback
    }
    throw SimulationApiError.fromApiResponse(response.status, body);
  }

  return (await response.json()) as SimulationResponse;
}

/**
 * Fetches the most recent simulation run for a project.
 *
 * Endpoint: GET /api/v1/projects/:projectId/simulations/latest
 */
export async function getLatestProjectSimulationRun(
  projectId: string,
  signal?: AbortSignal,
): Promise<SimulationResponse> {
  const url = `${customBaseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/simulations/latest`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal,
    });
  } catch (error) {
    throw SimulationApiError.fromNetworkError(error);
  }

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Non-JSON fallback
    }
    throw SimulationApiError.fromApiResponse(response.status, body);
  }

  return (await response.json()) as SimulationResponse;
}
