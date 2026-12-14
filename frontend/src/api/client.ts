import { getApiBaseUrl } from "./simulationApi";
import type { ApiErrorDetail } from "./types";

export interface ApiErrorResponsePayload {
  error?: {
    code?: string;
    message?: string;
    severity?: "warning" | "error" | "critical";
    request_id?: string | null;
    suggestion?: string | null;
    details?: Array<{
      field?: string | null;
      message?: string;
      type?: string | null;
    }>;
  };
}

export class ApiClientError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly severity: "warning" | "error" | "critical";
  readonly suggestion: string | null;
  readonly details: ApiErrorDetail[];
  readonly requestId: string | null;

  constructor(params: {
    message: string;
    statusCode: number;
    code?: string;
    severity?: "warning" | "error" | "critical";
    suggestion?: string | null;
    details?: ApiErrorDetail[];
    requestId?: string | null;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.statusCode = params.statusCode;
    this.code = params.code ?? "UNKNOWN_ERROR";
    this.severity = params.severity ?? "error";
    this.suggestion = params.suggestion ?? null;
    this.details = params.details ?? [];
    this.requestId = params.requestId ?? null;
  }

  get isSessionExpired(): boolean {
    return this.code === "SESSION_EXPIRED";
  }

  get isSessionRevoked(): boolean {
    return this.code === "SESSION_REVOKED";
  }

  get isRevisionConflict(): boolean {
    return this.code === "REVISION_CONFLICT" || this.statusCode === 409;
  }

  get isNotFound(): boolean {
    return this.statusCode === 404;
  }

  get isForbidden(): boolean {
    return this.statusCode === 403;
  }

  toUserMessage(): string {
    if (this.suggestion) {
      return `${this.message} ${this.suggestion}`;
    }
    return this.message;
  }

  static fromResponse(statusCode: number, payload: unknown): ApiClientError {
    if (payload && typeof payload === "object" && "error" in payload) {
      const err = (payload as ApiErrorResponsePayload).error;
      if (err) {
        return new ApiClientError({
          message: err.message || `Request failed with status ${statusCode}`,
          statusCode,
          code: err.code || `HTTP_${statusCode}`,
          severity: err.severity || "error",
          suggestion: err.suggestion || null,
          requestId: err.request_id || null,
          details: Array.isArray(err.details)
            ? err.details.map((d) => ({
                field: d.field || null,
                message: d.message || "Validation error",
                type: d.type || null,
              }))
            : [],
        });
      }
    }

    return new ApiClientError({
      message: `Request failed with status ${statusCode}`,
      statusCode,
      code: `HTTP_${statusCode}`,
      severity: "error",
    });
  }

  static fromNetworkError(err: unknown): ApiClientError {
    const message = err instanceof Error ? err.message : "Network request failed";
    return new ApiClientError({
      message: `Unable to reach server: ${message}`,
      statusCode: 0,
      code: "NETWORK_ERROR",
      severity: "error",
      suggestion: "Check your network connection and ensure the backend server is running.",
    });
  }
}

export interface RequestOptions extends RequestInit {
  token?: string | null;
  skipAuth?: boolean;
}

// Token provider callback for automatic session injection without circular imports
type TokenProvider = () => string | null;
type UnauthHandler = (failedToken?: string) => void;

let globalTokenProvider: TokenProvider | null = null;
let globalUnauthHandler: UnauthHandler | null = null;

export function registerTokenProvider(provider: TokenProvider): void {
  globalTokenProvider = provider;
}

export function registerUnauthHandler(handler: UnauthHandler): void {
  globalUnauthHandler = handler;
}

/**
 * Centralized authenticated fetch wrapper.
 * Automatically injects X-Session-Token header, parses standard JSON responses,
 * and handles 401 session revocation/expiration callbacks safely.
 */
export async function apiFetch<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (options.body && !headers.has("Content-Type") && typeof options.body === "string") {
    headers.set("Content-Type", "application/json");
  }

  const tokenToUse =
    options.token !== undefined
      ? options.token
      : !options.skipAuth && globalTokenProvider
        ? globalTokenProvider()
        : null;

  if (tokenToUse) {
    headers.set("X-Session-Token", tokenToUse);
  }

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers,
    });
  } catch (err) {
    throw ApiClientError.fromNetworkError(err);
  }

  if (!res.ok) {
    let errPayload: unknown = null;
    try {
      errPayload = await res.json();
    } catch {
      // Non-JSON response
    }

    const apiError = ApiClientError.fromResponse(res.status, errPayload);

    // If session expired or revoked, inform the auth handler with the token that failed
    if (res.status === 401 && globalUnauthHandler && tokenToUse) {
      globalUnauthHandler(tokenToUse);
    }

    throw apiError;
  }

  if (res.status === 204) {
    return undefined as unknown as T;
  }

  try {
    return (await res.json()) as T;
  } catch {
    return undefined as unknown as T;
  }
}
