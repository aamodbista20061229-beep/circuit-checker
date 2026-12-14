import { apiFetch } from "./client";
import type {
  AuthTokenResponse,
  UserLoginPayload,
  UserRegisterPayload,
} from "../auth/types";

/**
 * Register a new user account.
 */
export async function registerUser(payload: UserRegisterPayload): Promise<AuthTokenResponse> {
  return apiFetch<AuthTokenResponse>("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * Log in to an existing user account.
 */
export async function loginUser(payload: UserLoginPayload): Promise<AuthTokenResponse> {
  return apiFetch<AuthTokenResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * Log out of active user session and revoke token on server.
 */
export async function logoutUser(): Promise<{ message: string }> {
  return apiFetch<{ message: string }>("/api/v1/auth/logout", {
    method: "POST",
  });
}

/**
 * Retrieve current authenticated user and session details.
 */
export async function getAuthMe(): Promise<AuthTokenResponse> {
  return apiFetch<AuthTokenResponse>("/api/v1/auth/me", {
    method: "GET",
  });
}
