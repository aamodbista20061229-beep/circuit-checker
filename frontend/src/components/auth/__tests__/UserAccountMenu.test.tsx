import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { UserAccountMenu } from "../UserAccountMenu";
import { sessionManager } from "../../../auth/sessionManager";

describe("UserAccountMenu", () => {
  const mockOpenAuthModal = vi.fn();
  const mockNavigateDashboard = vi.fn();
  const mockNavigateEditor = vi.fn();
  const mockOpenClaimModal = vi.fn();
  const mockSessionReset = vi.fn();

  beforeEach(() => {
    vi.restoreAllMocks();
    mockOpenAuthModal.mockClear();
    mockNavigateDashboard.mockClear();
    mockNavigateEditor.mockClear();
    mockOpenClaimModal.mockClear();
    mockSessionReset.mockClear();
    vi.spyOn(sessionManager, "getOrInitSession").mockResolvedValue("test_tok");
  });

  it("renders GuestIdentityPill and Sign In button when unauthenticated", async () => {
    vi.spyOn(sessionManager, "getUser").mockReturnValue(null);
    vi.spyOn(sessionManager, "getSession").mockReturnValue({
      session_id: "sess_guest_1",
      display_name: "Guest Explorer",
      is_legacy: false,
      created_at: "2026-01-01",
      last_seen_at: "2026-01-01",
      expires_at: "2026-01-08",
    });

    await act(async () => {
      render(
        <UserAccountMenu
          effectiveRole="local"
          onOpenAuthModal={mockOpenAuthModal}
          onNavigateDashboard={mockNavigateDashboard}
          onNavigateEditor={mockNavigateEditor}
          onOpenClaimModal={mockOpenClaimModal}
          onSessionReset={mockSessionReset}
        />
      );
    });

    expect(screen.getByText("Guest Explorer")).toBeDefined();
    const signInBtn = screen.getByTestId("account-menu-signin");
    expect(signInBtn).toBeDefined();

    fireEvent.click(signInBtn);
    expect(mockOpenAuthModal).toHaveBeenCalledWith("login");
  });

  it("renders user avatar and opens dropdown with dashboard, claim, and signout options", async () => {
    vi.spyOn(sessionManager, "getUser").mockReturnValue({
      id: "usr_alice",
      email: "alice@circuits.dev",
      display_name: "Alice Engineer",
      created_at: "2026-01-01",
    });
    vi.spyOn(sessionManager, "logout").mockResolvedValue(undefined);

    await act(async () => {
      render(
        <UserAccountMenu
          effectiveRole="owner"
          onOpenAuthModal={mockOpenAuthModal}
          onNavigateDashboard={mockNavigateDashboard}
          onNavigateEditor={mockNavigateEditor}
          onOpenClaimModal={mockOpenClaimModal}
          onSessionReset={mockSessionReset}
        />
      );
    });

    const toggle = screen.getByTestId("user-account-dropdown-toggle");
    expect(toggle).toBeDefined();
    expect(screen.getByText("Alice Engineer")).toBeDefined();

    // Open dropdown
    fireEvent.click(toggle);

    expect(screen.getByText("alice@circuits.dev")).toBeDefined();

    // Click My Projects
    const dashboardBtn = screen.getByTestId("account-menu-dashboard");
    fireEvent.click(dashboardBtn);
    expect(mockNavigateDashboard).toHaveBeenCalledTimes(1);

    // Reopen and click Claim Guest Projects
    fireEvent.click(toggle);
    const claimBtn = screen.getByTestId("account-menu-claim");
    fireEvent.click(claimBtn);
    expect(mockOpenClaimModal).toHaveBeenCalledTimes(1);

    // Reopen and click Sign Out
    fireEvent.click(toggle);
    const signOutBtn = screen.getByTestId("account-menu-signout");
    await act(async () => {
      fireEvent.click(signOutBtn);
    });

    expect(sessionManager.logout).toHaveBeenCalledTimes(1);
    expect(mockSessionReset).toHaveBeenCalledTimes(1);
  });
});
