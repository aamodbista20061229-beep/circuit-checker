import { describe, expect, it, vi, beforeEach } from "vitest";
import { extractAndScrubInvitationToken, loadInvitationPreview } from "../invitationHandler";
import * as invitationsApi from "../../api/invitationsApi";

describe("invitationHandler", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("extractAndScrubInvitationToken extracts token from hash and scrubs it", () => {
    const replaceStateMock = vi.fn();
    (globalThis as any).window = {
      location: {
        hash: "#invite=inv_secret_token_123",
        pathname: "/app",
        search: "?theme=dark",
      },
      history: {
        state: null,
        replaceState: replaceStateMock,
      },
    };

    const token = extractAndScrubInvitationToken();
    expect(token).toBe("inv_secret_token_123");
    expect(replaceStateMock).toHaveBeenCalledWith(null, "", "/app?theme=dark");
  });

  it("extractAndScrubInvitationToken preserves other hash fragments", () => {
    const replaceStateMock = vi.fn();
    (globalThis as any).window = {
      location: {
        hash: "#other=param&invite=token_abc_xyz&view=grid",
        pathname: "/",
        search: "",
      },
      history: {
        state: null,
        replaceState: replaceStateMock,
      },
    };

    const token = extractAndScrubInvitationToken();
    expect(token).toBe("token_abc_xyz");
    expect(replaceStateMock).toHaveBeenCalledWith(null, "", "/#other=param&view=grid");
  });

  it("returns null when no invite token is in the hash", () => {
    (globalThis as any).window = {
      location: {
        hash: "#view=grid",
        pathname: "/",
        search: "",
      },
      history: {
        replaceState: vi.fn(),
      },
    };

    const token = extractAndScrubInvitationToken();
    expect(token).toBeNull();
  });

  it("loadInvitationPreview calls canonical previewInvitation", async () => {
    vi.spyOn(invitationsApi, "previewInvitation").mockResolvedValue({
      workspace_id: "ws_1",
      workspace_name: "Workspace 1",
      target_project_id: "p_1",
      project_name: "Test Project",
      role: "editor",
      inviter_display_name: "Alice",
      expires_at: "2026-01-08",
    });

    const preview = await loadInvitationPreview("test_tok");
    expect(invitationsApi.previewInvitation).toHaveBeenCalledWith("test_tok");
    expect(preview.role).toBe("editor");
  });
});
