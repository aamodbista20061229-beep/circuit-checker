import type { ApiErrorDetail } from "./types";

/**
 * Type guard for checking if an unknown value is a structured record.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Rich, type-safe API error thrown by simulation and validation requests.
 * Preserves structured backend details (code, suggestion, field errors, request ID).
 */
export class SimulationApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly severity: "warning" | "error" | "critical";
  readonly suggestion: string | null;
  readonly details: ApiErrorDetail[];
  readonly requestId: string | null;
  readonly cause?: unknown;

  constructor(params: {
    message: string;
    statusCode?: number;
    code?: string;
    severity?: "warning" | "error" | "critical";
    suggestion?: string | null;
    details?: ApiErrorDetail[];
    requestId?: string | null;
    cause?: unknown;
  }) {
    super(params.message);
    this.name = "SimulationApiError";
    this.statusCode = params.statusCode ?? 0;
    this.code = params.code ?? "UNKNOWN_ERROR";
    this.severity = params.severity ?? "error";
    this.suggestion = params.suggestion ?? null;
    this.details = params.details ?? [];
    this.requestId = params.requestId ?? null;
    if (params.cause) {
      this.cause = params.cause;
    }
  }

  /**
   * True if the error indicates a singular circuit matrix (e.g. missing ground, floating node).
   */
  get isSingularCircuit(): boolean {
    return this.code === "SINGULAR_CIRCUIT";
  }

  /**
   * True if the error was caused by circuit or schema validation failure.
   */
  get isValidationError(): boolean {
    return (
      this.code === "SIMULATION_VALIDATION_ERROR" ||
      this.code === "VALIDATION_ERROR" ||
      this.statusCode === 422
    );
  }

  /**
   * True if the request was cancelled via an AbortSignal.
   */
  get isAborted(): boolean {
    return this.code === "ABORT_ERROR";
  }

  /**
   * True if the error was caused by a network disconnect or unreachable server.
   */
  get isNetworkError(): boolean {
    return this.code === "NETWORK_ERROR";
  }

  /**
   * Returns a friendly user-facing message, appending actionable suggestions if available.
   */
  toUserMessage(): string {
    if (this.suggestion) {
      return `${this.message} ${this.suggestion}`;
    }
    return this.message;
  }

  /**
   * Factory method to build a SimulationApiError from an HTTP response and parsed body.
   */
  static fromApiResponse(statusCode: number, body: unknown): SimulationApiError {
    if (isRecord(body) && isRecord(body.error)) {
      const err = body.error as Record<string, unknown>;
      const code = typeof err.code === "string" ? err.code : "HTTP_ERROR";
      const message =
        typeof err.message === "string"
          ? err.message
          : `Request failed with status ${statusCode}`;
      const severity =
        err.severity === "warning" || err.severity === "critical"
          ? err.severity
          : "error";
      const suggestion =
        typeof err.suggestion === "string" ? err.suggestion : null;
      const requestId =
        typeof err.request_id === "string" ? err.request_id : null;

      let details: ApiErrorDetail[] = [];
      if (Array.isArray(err.details)) {
        details = err.details
          .filter(isRecord)
          .map((d) => ({
            field: typeof d.field === "string" ? d.field : null,
            message: typeof d.message === "string" ? d.message : "Validation error",
            type: typeof d.type === "string" ? d.type : null,
          }));
      }

      return new SimulationApiError({
        message,
        statusCode,
        code,
        severity,
        suggestion,
        details,
        requestId,
      });
    }

    return new SimulationApiError({
      message: `Request failed with status ${statusCode}`,
      statusCode,
      code: `HTTP_${statusCode}`,
      severity: "error",
    });
  }

  /**
   * Factory method to build a SimulationApiError from a network rejection or AbortError.
   */
  static fromNetworkError(error: unknown): SimulationApiError {
    if (error instanceof SimulationApiError) {
      return error;
    }

    if (error instanceof DOMException && error.name === "AbortError") {
      return new SimulationApiError({
        message: "Simulation request was cancelled.",
        statusCode: 0,
        code: "ABORT_ERROR",
        severity: "warning",
        cause: error,
      });
    }

    if (error instanceof Error && error.name === "AbortError") {
      return new SimulationApiError({
        message: "Simulation request was cancelled.",
        statusCode: 0,
        code: "ABORT_ERROR",
        severity: "warning",
        cause: error,
      });
    }

    const message =
      error instanceof Error ? error.message : "Network request failed";

    return new SimulationApiError({
      message: `Unable to reach simulation engine: ${message}`,
      statusCode: 0,
      code: "NETWORK_ERROR",
      severity: "error",
      suggestion: "Check that the backend server is running and accessible.",
      cause: error,
    });
  }
}
