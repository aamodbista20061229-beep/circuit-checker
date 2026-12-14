import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { GuestIdentityPill } from "../GuestIdentityPill";
import { sessionManager } from "../../../auth/sessionManager";

describe("GuestIdentityPill", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(sessionManager, "getOrInitSession").mockResolvedValue("test_tok");
  });

  it("renders guest name and role badge", async () => {
    vi.spyOn(sessionManager, "getSession").mockReturnValue({
      session_id: "sess_12345678",
      display_name: "Alice Engineer",
      is_legacy: false,
      created_at: "2026-01-01",
      last_seen_at: "2026-01-01",
      expires_at: "2026-01-08",
    });

    await act(async () => {
      render(<GuestIdentityPill effectiveRole="editor" />);
    });

    expect(screen.getByText("Alice Engineer")).toBeDefined();
    expect(screen.getByText("editor")).toBeDefined();
  });

  it("opens popover on click and shows session details", async () => {
    vi.spyOn(sessionManager, "getSession").mockReturnValue({
      session_id: "sess_abcdef12",
      display_name: "Bob",
      is_legacy: false,
      created_at: "2026-01-01",
      last_seen_at: "2026-01-01",
      expires_at: "2026-01-08",
    });

    await act(async () => {
      render(<GuestIdentityPill effectiveRole="owner" />);
    });

    const button = screen.getByTitle("Guest Identity & Collaboration Status");
    fireEvent.click(button);

    expect(screen.getByText("Guest Identity")).toBeDefined();
    expect(screen.getByText("sess_abc...")).toBeDefined();
    expect(screen.getByText("Edit")).toBeDefined();
  });
});
