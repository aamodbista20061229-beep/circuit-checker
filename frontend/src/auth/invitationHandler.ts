import { previewInvitation } from "../api/invitationsApi";
import type { InvitationPreview } from "./types";

/**
 * Checks window.location.hash for an invitation token (`#invite=<token>`).
 * If found, IMMEDIATELY scrubs the token from the URL hash using window.history.replaceState
 * so the secret token does not persist in browser history, address bar, or referral headers.
 */
export function extractAndScrubInvitationToken(): string | null {
  if (typeof window === "undefined" || !window.location || !window.location.hash) {
    return null;
  }

  const rawHash = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;

  if (!rawHash) return null;

  // Match invite=<token>
  const match = rawHash.match(/(?:^|&)invite=([a-zA-Z0-9_-]+)/);
  if (!match || !match[1]) return null;

  const token = match[1];

  // Scrub the invite token from the hash, preserving any other hash fragments
  const cleanedHash = rawHash
    .replace(/(?:^|&)invite=[a-zA-Z0-9_-]+/, "")
    .replace(/^&/, "");

  const targetUrl =
    (window.location.pathname || "/") +
    (window.location.search || "") +
    (cleanedHash ? `#${cleanedHash}` : "");

  try {
    if (window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState(window.history.state, "", targetUrl);
    }
  } catch {
    // In restricted sandbox/iframe environments, replaceState may throw; continue gracefully
  }

  return token;
}

/**
 * Fetches the preview for an invitation token using the canonical POST preview endpoint.
 */
export async function loadInvitationPreview(
  token: string
): Promise<InvitationPreview> {
  return previewInvitation(token);
}
