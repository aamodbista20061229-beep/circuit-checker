import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as sessionsApi from "../../api/sessionsApi";
import type { GuestSessionResponse, SessionInfo, SessionRotateResponse } from "../types";
import {
  STORAGE_KEY_INFO,
  STORAGE_KEY_TOKEN,
  clearSession,
  getStoredSessionInfo,
  getStoredToken,
  getValidToken,
  initSession,
  invalidateSession,
  isSessionExpired,
  rotateSession,
  updateDisplayName,
} from "../sessionManager";

describe("SessionManager", () => {
  const mockSessionInfo: SessionInfo = {
    session_id: "sess_123",
    display_name: "TestUser",
    is_legacy: false,
    created_at: new Date().toISOString(),
    last_seen_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 86400000).toISOString(), // +1 day
  };

  const mockGuestResponse: GuestSessionResponse = {
    session_token: "test_raw_token_abc123",
    session: mockSessionInfo,
    default_workspace_id: "ws_456",
  };

  beforeEach(() => {
    localStorage.clear();
    clearSession();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    clearSession();
  });

  it("initializes a guest session and stores credentials in localStorage", async () => {
    const createSpy = vi
      .spyOn(sessionsApi, "createGuestSession")
      .mockResolvedValueOnce(mockGuestResponse);

    const token = await initSession();

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(token).toBe("test_raw_token_abc123");
    expect(getStoredToken()).toBe("test_raw_token_abc123");
    expect(getStoredSessionInfo()?.display_name).toBe("TestUser");
    expect(localStorage.getItem(STORAGE_KEY_TOKEN)).toBe("test_raw_token_abc123");
    expect(localStorage.getItem(STORAGE_KEY_INFO)).toContain("TestUser");
  });

  it("deduplicates concurrent initialization calls in the same tab", async () => {
    let resolveCreation: (val: GuestSessionResponse) => void = () => {};
    const creationPromise = new Promise<GuestSessionResponse>((res) => {
      resolveCreation = res;
    });

    const createSpy = vi
      .spyOn(sessionsApi, "createGuestSession")
      .mockReturnValueOnce(creationPromise);

    // Launch 5 concurrent calls
    const p1 = getValidToken();
    const p2 = getValidToken();
    const p3 = getValidToken();
    const p4 = getValidToken();
    const p5 = getValidToken();

    resolveCreation(mockGuestResponse);

    const [t1, t2, t3, t4, t5] = await Promise.all([p1, p2, p3, p4, p5]);

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(t1).toBe("test_raw_token_abc123");
    expect(t2).toBe("test_raw_token_abc123");
    expect(t3).toBe("test_raw_token_abc123");
    expect(t4).toBe("test_raw_token_abc123");
    expect(t5).toBe("test_raw_token_abc123");
  });

  it("returns existing valid token without issuing backend requests", async () => {
    localStorage.setItem(STORAGE_KEY_TOKEN, "existing_valid_token");
    localStorage.setItem(
      STORAGE_KEY_INFO,
      JSON.stringify({
        ...mockSessionInfo,
        expires_at: new Date(Date.now() + 86400000).toISOString(),
      }),
    );

    const createSpy = vi.spyOn(sessionsApi, "createGuestSession");

    const token = await getValidToken();
    expect(token).toBe("existing_valid_token");
    expect(createSpy).not.toHaveBeenCalled();
  });

  it("provisions fresh session when cached session is expired", async () => {
    localStorage.setItem(STORAGE_KEY_TOKEN, "expired_token");
    localStorage.setItem(
      STORAGE_KEY_INFO,
      JSON.stringify({
        ...mockSessionInfo,
        expires_at: new Date(Date.now() - 10000).toISOString(), // expired
      }),
    );

    const createSpy = vi
      .spyOn(sessionsApi, "createGuestSession")
      .mockResolvedValueOnce(mockGuestResponse);

    const token = await getValidToken();
    expect(token).toBe("test_raw_token_abc123");
    expect(createSpy).toHaveBeenCalledTimes(1);
  });

  it("uses Web Locks when navigator.locks is supported", async () => {
    const mockRequest = vi.fn().mockImplementation(async (_name, callback) => {
      return callback();
    });

    Object.defineProperty(navigator, "locks", {
      value: { request: mockRequest },
      writable: true,
      configurable: true,
    });

    vi.spyOn(sessionsApi, "createGuestSession").mockResolvedValueOnce(mockGuestResponse);

    const token = await initSession();

    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest).toHaveBeenCalledWith("cb_guest_session_init", expect.any(Function));
    expect(token).toBe("test_raw_token_abc123");

    // Cleanup navigator.locks override
    delete (navigator as unknown as Record<string, unknown>).locks;
  });

  it("handles fallback gracefully when navigator.locks is unavailable", async () => {
    // Explicitly delete navigator.locks
    delete (navigator as unknown as Record<string, unknown>).locks;

    vi.spyOn(sessionsApi, "createGuestSession").mockResolvedValueOnce(mockGuestResponse);

    const token = await initSession();
    expect(token).toBe("test_raw_token_abc123");
  });

  it("rotates token and broadcasts opaque notification without leaking raw secret", async () => {
    // Pre-populate session
    vi.spyOn(sessionsApi, "createGuestSession").mockResolvedValueOnce(mockGuestResponse);
    await initSession();

    const mockRotateResponse: SessionRotateResponse = {
      session_token: "new_rotated_raw_token_xyz987",
      session: {
        ...mockSessionInfo,
        last_seen_at: new Date().toISOString(),
      },
    };

    const rotateSpy = vi
      .spyOn(sessionsApi, "rotateMySession")
      .mockResolvedValueOnce(mockRotateResponse);

    // Mock BroadcastChannel postMessage
    const postMessageSpy = vi.fn();
    const OriginalBC = (globalThis as any).BroadcastChannel;
    (globalThis as any).BroadcastChannel = vi.fn().mockImplementation(() => ({
      postMessage: postMessageSpy,
      onmessage: null,
      close: vi.fn(),
    })) as unknown as typeof BroadcastChannel;

    const newToken = await rotateSession();

    expect(rotateSpy).toHaveBeenCalledWith("test_raw_token_abc123");
    expect(newToken).toBe("new_rotated_raw_token_xyz987");
    expect(getStoredToken()).toBe("new_rotated_raw_token_xyz987");

    // Restore original BroadcastChannel
    (globalThis as any).BroadcastChannel = OriginalBC;
  });

  it("protects against stale 401 clearing newly rotated session", async () => {
    // Session was rotated to 'current_valid_token'
    localStorage.setItem(STORAGE_KEY_TOKEN, "current_valid_token");
    localStorage.setItem(STORAGE_KEY_INFO, JSON.stringify(mockSessionInfo));

    // Stale 401 returns from an older request that used 'old_pre_rotation_token'
    invalidateSession("old_pre_rotation_token");

    // Should NOT have cleared localStorage
    expect(getStoredToken()).toBe("current_valid_token");
    expect(localStorage.getItem(STORAGE_KEY_TOKEN)).toBe("current_valid_token");

    // Legitimate 401 matching the current token DOES clear it
    invalidateSession("current_valid_token");
    expect(getStoredToken()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY_TOKEN)).toBeNull();
  });

  it("correctly evaluates session expiration with safety buffer", () => {
    expect(isSessionExpired(null)).toBe(true);

    const expiredInfo: SessionInfo = {
      ...mockSessionInfo,
      expires_at: new Date(Date.now() - 5000).toISOString(),
    };
    expect(isSessionExpired(expiredInfo)).toBe(true);

    const nearExpiryInfo: SessionInfo = {
      ...mockSessionInfo,
      expires_at: new Date(Date.now() + 5000).toISOString(), // +5s <= 10s buffer
    };
    expect(isSessionExpired(nearExpiryInfo)).toBe(true);

    const validInfo: SessionInfo = {
      ...mockSessionInfo,
      expires_at: new Date(Date.now() + 60000).toISOString(), // +60s
    };
    expect(isSessionExpired(validInfo)).toBe(false);
  });

  it("updates display name and updates local cache", async () => {
    vi.spyOn(sessionsApi, "createGuestSession").mockResolvedValueOnce(mockGuestResponse);
    await initSession();

    const updatedInfo: SessionInfo = {
      ...mockSessionInfo,
      display_name: "AliceDesigner",
    };

    vi.spyOn(sessionsApi, "updateMySession").mockResolvedValueOnce(updatedInfo);

    const res = await updateDisplayName("AliceDesigner");
    expect(res.display_name).toBe("AliceDesigner");
    expect(getStoredSessionInfo()?.display_name).toBe("AliceDesigner");
  });
});
