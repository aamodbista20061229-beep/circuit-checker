import { apiFetch } from "./client";
import type {
  GuestSessionResponse,
  SessionInfo,
  SessionRotateResponse,
} from "../auth/types";

export async function createGuestSession(
  displayName?: string,
): Promise<GuestSessionResponse> {
  return apiFetch<GuestSessionResponse>("/api/v1/sessions/guest", {
    method: "POST",
    skipAuth: true,
    body: JSON.stringify(displayName ? { display_name: displayName } : {}),
  });
}

export async function getMySession(token?: string): Promise<SessionInfo> {
  return apiFetch<SessionInfo>("/api/v1/sessions/me", {
    method: "GET",
    token,
  });
}

export async function updateMySession(
  displayName: string,
  token?: string,
): Promise<SessionInfo> {
  return apiFetch<SessionInfo>("/api/v1/sessions/me", {
    method: "PATCH",
    token,
    body: JSON.stringify({ display_name: displayName }),
  });
}

export async function revokeMySession(token?: string): Promise<void> {
  return apiFetch<void>("/api/v1/sessions/me", {
    method: "DELETE",
    token,
  });
}

export async function rotateMySession(
  token?: string,
): Promise<SessionRotateResponse> {
  return apiFetch<SessionRotateResponse>("/api/v1/sessions/rotate", {
    method: "POST",
    token,
  });
}
