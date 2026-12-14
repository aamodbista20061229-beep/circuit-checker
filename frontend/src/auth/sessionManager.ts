import { registerTokenProvider, registerUnauthHandler } from "../api/client";
import * as sessionsApi from "../api/sessionsApi";
import * as authApi from "../api/authApi";
import * as projectsApi from "../api/projectsApi";
import type {
  AuthTokenResponse,
  SessionBroadcastMessage,
  SessionInfo,
  UserInfo,
  UserLoginPayload,
  UserRegisterPayload,
} from "./types";

export const STORAGE_KEY_TOKEN = "cb_session_token_v1";
export const STORAGE_KEY_INFO = "cb_session_info_v1";
export const STORAGE_KEY_USER = "cb_user_info_v1";
export const BROADCAST_CHANNEL_NAME = "cb_session_sync_v1";
export const WEB_LOCK_NAME = "cb_guest_session_init";

// In-memory cache for fast synchronous reads
let memoryToken: string | null = null;
let memoryInfo: SessionInfo | null = null;
let memoryUser: UserInfo | null = null;
let inFlightInitPromise: Promise<string> | null = null;

// Subscribers for session state changes
const listeners = new Set<(info: SessionInfo | null) => void>();

// Safe BroadcastChannel initialization
let broadcastChannel: BroadcastChannel | null = null;
if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") {
  try {
    broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    broadcastChannel.onmessage = (event: MessageEvent<SessionBroadcastMessage>) => {
      handleBroadcastMessage(event.data);
    };
  } catch {
    broadcastChannel = null;
  }
}

// Storage event listener for cross-tab localStorage updates
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e: StorageEvent) => {
    if (e.key === STORAGE_KEY_TOKEN || e.key === STORAGE_KEY_INFO || e.key === STORAGE_KEY_USER) {
      syncFromLocalStorage();
    }
  });
}

/**
 * Handle cross-tab opaque lifecycle messages.
 * Never receives raw tokens; always re-reads authoritative state from localStorage.
 */
function handleBroadcastMessage(msg: SessionBroadcastMessage): void {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "SESSION_ROTATED" || msg.type === "SESSION_UPDATED") {
    syncFromLocalStorage();
  } else if (msg.type === "SESSION_REVOKED") {
    clearMemoryState();
    notifyListeners();
  }
}

/**
 * Sync in-memory cache from localStorage.
 */
function syncFromLocalStorage(): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  const token = window.localStorage.getItem(STORAGE_KEY_TOKEN);
  const infoRaw = window.localStorage.getItem(STORAGE_KEY_INFO);
  const userRaw = window.localStorage.getItem(STORAGE_KEY_USER);

  memoryToken = token || null;
  if (infoRaw) {
    try {
      memoryInfo = JSON.parse(infoRaw) as SessionInfo;
    } catch {
      memoryInfo = null;
    }
  } else {
    memoryInfo = null;
  }

  if (userRaw) {
    try {
      memoryUser = JSON.parse(userRaw) as UserInfo;
    } catch {
      memoryUser = null;
    }
  } else {
    memoryUser = null;
  }
  notifyListeners();
}

/**
 * Clear in-memory cache without clearing localStorage.
 */
function clearMemoryState(): void {
  memoryToken = null;
  memoryInfo = null;
  memoryUser = null;
}

/**
 * Notify all registered change listeners.
 */
function notifyListeners(): void {
  const current = getStoredSessionInfo();
  for (const listener of listeners) {
    try {
      listener(current);
    } catch (err) {
      console.error("Error in session listener:", err);
    }
  }
}

/**
 * Persist token and session info to localStorage and memory cache.
 */
export function persistSession(token: string, info: SessionInfo, user?: UserInfo | null): void {
  memoryToken = token;
  memoryInfo = info;
  if (user !== undefined) {
    memoryUser = user;
  }
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY_TOKEN, token);
      window.localStorage.setItem(STORAGE_KEY_INFO, JSON.stringify(info));
      if (memoryUser) {
        window.localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(memoryUser));
      } else {
        window.localStorage.removeItem(STORAGE_KEY_USER);
      }
    } catch (err) {
      console.warn("Failed to write session to localStorage:", err);
    }
  }
  notifyListeners();
}

/**
 * Clear token and session info from localStorage and memory cache.
 */
export function clearSession(): void {
  clearMemoryState();
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY_TOKEN);
      window.localStorage.removeItem(STORAGE_KEY_INFO);
      window.localStorage.removeItem(STORAGE_KEY_USER);
    } catch (err) {
      console.warn("Failed to remove session from localStorage:", err);
    }
  }
  notifyListeners();
}

/**
 * Synchronous accessor for currently stored raw token.
 */
export function getStoredToken(): string | null {
  if (memoryToken) return memoryToken;
  if (typeof window !== "undefined" && window.localStorage) {
    const stored = window.localStorage.getItem(STORAGE_KEY_TOKEN);
    if (stored) {
      memoryToken = stored;
      return stored;
    }
  }
  return null;
}

/**
 * Synchronous accessor for currently stored SessionInfo.
 */
export function getStoredSessionInfo(): SessionInfo | null {
  if (memoryInfo) return memoryInfo;
  if (typeof window !== "undefined" && window.localStorage) {
    const raw = window.localStorage.getItem(STORAGE_KEY_INFO);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as SessionInfo;
        memoryInfo = parsed;
        return parsed;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Returns true if the session info is expired based on UTC timestamp.
 */
export function isSessionExpired(info: SessionInfo | null): boolean {
  if (!info || !info.expires_at) return true;
  const expiresMs = new Date(info.expires_at).getTime();
  if (Number.isNaN(expiresMs)) return true;
  // Consider expired if less than 10 seconds remain
  return expiresMs <= Date.now() + 10000;
}

/**
 * Invalidate stored session on 401, with protection against stale rotation races.
 * If failedToken is supplied, only clears if failedToken matches current stored token.
 */
export function invalidateSession(failedToken?: string): void {
  const current = getStoredToken();
  if (failedToken && current && failedToken !== current) {
    // Stale 401 from an older token before rotation; keep the newly rotated token!
    return;
  }
  clearSession();
  try {
    broadcastChannel?.postMessage({ type: "SESSION_REVOKED" });
  } catch {
    // Ignore postMessage failure
  }
}

/**
 * Internal single-tab execution of guest session creation.
 */
async function performGuestSessionCreation(): Promise<string> {
  const res = await sessionsApi.createGuestSession();
  persistSession(res.session_token, res.session);
  return res.session_token;
}

/**
 * Initializes a new guest session.
 * Uses Web Locks (navigator.locks) to coalesce concurrent cross-tab requests,
 * with graceful in-flight Promise fallback for environments without Web Locks.
 */
export async function initSession(): Promise<string> {
  // Check if valid token already exists
  const existingToken = getStoredToken();
  const existingInfo = getStoredSessionInfo();
  if (existingToken && !isSessionExpired(existingInfo)) {
    return existingToken;
  }

  // Same-tab deduplication
  if (inFlightInitPromise) {
    return inFlightInitPromise;
  }

  inFlightInitPromise = (async () => {
    try {
      // Cross-tab Web Locks coordination
      if (
        typeof navigator !== "undefined" &&
        navigator.locks &&
        typeof navigator.locks.request === "function"
      ) {
        return await navigator.locks.request(WEB_LOCK_NAME, async () => {
          // Double-check inside the lock in case another tab created it while waiting
          const lockedToken = getStoredToken();
          const lockedInfo = getStoredSessionInfo();
          if (lockedToken && !isSessionExpired(lockedInfo)) {
            return lockedToken;
          }
          return await performGuestSessionCreation();
        });
      }

      // Fallback for environments without Web Locks (e.g. headless tests)
      return await performGuestSessionCreation();
    } finally {
      inFlightInitPromise = null;
    }
  })();

  return inFlightInitPromise;
}

/**
 * Retrieves a valid session token, automatically provisioning a guest session if needed.
 */
export async function getValidToken(): Promise<string> {
  const token = getStoredToken();
  const info = getStoredSessionInfo();
  if (token && !isSessionExpired(info)) {
    return token;
  }
  return initSession();
}

/**
 * Update the active session's display name.
 */
export async function updateDisplayName(name: string): Promise<SessionInfo> {
  const token = await getValidToken();
  const updatedInfo = await sessionsApi.updateMySession(name, token);
  if (memoryToken) {
    persistSession(memoryToken, updatedInfo);
  }
  try {
    broadcastChannel?.postMessage({ type: "SESSION_UPDATED" });
  } catch {
    // Broadcast failure ignored
  }
  return updatedInfo;
}

/**
 * Atomically rotate the active session secret token.
 * Stores new token in localStorage and broadcasts an opaque rotation notification.
 */
export async function rotateSession(): Promise<string> {
  const currentToken = await getValidToken();
  const res = await sessionsApi.rotateMySession(currentToken);

  persistSession(res.session_token, res.session);

  // Broadcast opaque notification (NO raw token over BroadcastChannel)
  try {
    broadcastChannel?.postMessage({
      type: "SESSION_ROTATED",
      rotationId: Date.now().toString(36),
    });
  } catch {
    // Ignore broadcast errors
  }

  return res.session_token;
}

/**
 * Explicitly revoke active session and notify peers.
 */
export async function revokeSession(): Promise<void> {
  const token = getStoredToken();
  if (token) {
    try {
      await sessionsApi.revokeMySession(token);
    } catch {
      // Even if network fails, clear local session
    }
  }
  clearSession();
  try {
    broadcastChannel?.postMessage({ type: "SESSION_REVOKED" });
  } catch {
    // Broadcast failure ignored
  }
}

/**
 * Subscribe to session state changes.
 */
export function onSessionChange(
  listener: (info: SessionInfo | null) => void,
): () => void {
  listeners.add(listener);
  // Initial callback with current state
  try {
    listener(getStoredSessionInfo());
  } catch (err) {
    console.error("Error in initial session listener invocation:", err);
  }
  return () => {
    listeners.delete(listener);
  };
}

// Hook up ApiClient with SessionManager
registerTokenProvider(() => getStoredToken());
registerUnauthHandler((failedToken) => invalidateSession(failedToken));

// Populate initial memory state on load
syncFromLocalStorage();

/**
 * Synchronous accessor for currently stored UserInfo.
 */
export function getStoredUser(): UserInfo | null {
  if (memoryUser) return memoryUser;
  if (typeof window !== "undefined" && window.localStorage) {
    const raw = window.localStorage.getItem(STORAGE_KEY_USER);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as UserInfo;
        memoryUser = parsed;
        return parsed;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Returns true if the active session is an anonymous guest session.
 */
export function isGuestSession(): boolean {
  return getStoredUser() === null;
}

/**
 * Log in to an account and replace session.
 */
export async function login(payload: UserLoginPayload): Promise<AuthTokenResponse> {
  const res = await authApi.loginUser(payload);
  const sessionInfo: SessionInfo = {
    session_id: res.session_id,
    display_name: res.display_name,
    is_legacy: false,
    created_at: res.user.created_at,
    last_seen_at: new Date().toISOString(),
    expires_at: res.expires_at,
  };
  persistSession(res.token, sessionInfo, res.user);
  return res;
}

/**
 * Register a new user account and replace session.
 */
export async function register(payload: UserRegisterPayload): Promise<AuthTokenResponse> {
  const res = await authApi.registerUser(payload);
  const sessionInfo: SessionInfo = {
    session_id: res.session_id,
    display_name: res.display_name,
    is_legacy: false,
    created_at: res.user.created_at,
    last_seen_at: new Date().toISOString(),
    expires_at: res.expires_at,
  };
  persistSession(res.token, sessionInfo, res.user);
  return res;
}

/**
 * Log out of active user session, revoke token on backend, clear local state,
 * and immediately re-provision a fresh guest session so app state is never left broken.
 */
export async function logout(): Promise<void> {
  try {
    await authApi.logoutUser();
  } catch {
    // Ignore network error on logout
  }
  clearSession();
  try {
    broadcastChannel?.postMessage({ type: "SESSION_REVOKED" });
  } catch {
    // Ignore broadcast error
  }
  await initSession();
}

/**
 * Claim guest projects into currently active user account.
 */
export async function claimProjects(guestToken: string): Promise<projectsApi.ClaimProjectsResponse> {
  return projectsApi.claimGuestProjects(guestToken);
}

export const sessionManager = {
  getStoredToken,
  getSession: getStoredSessionInfo,
  getUser: getStoredUser,
  isGuestSession,
  getOrInitSession: getValidToken,
  initSession,
  rotateSession,
  revokeSession,
  subscribe: onSessionChange,
  updateDisplayName,
  invalidateSession,
  clearSession,
  login,
  register,
  logout,
  claimProjects,
};
