import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { InvitationAcceptModal } from "../InvitationAcceptModal";
import * as invitationsApi from "../../../api/invitationsApi";
import type { InvitationPreview } from "../../../auth/types";

describe("InvitationAcceptModal", () => {
  const mockPreview: InvitationPreview = {
    workspace_id: "ws_123",
    workspace_name: "Lab Workspace",
    target_project_id: "proj_456",
    project_name: "RC Filter Schematic",
    inviter_display_name: "Dr. Smith",
    role: "editor",
    expires_at: new Date(Date.now() + 86400000).toISOString(), // tomorrow
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("does not render when open is false", () => {
    render(
      <InvitationAcceptModal
        open={false}
        token="tok_123"
        preview={mockPreview}
        onAccepted={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders invitation details when open", () => {
    render(
      <InvitationAcceptModal
        open={true}
        token="tok_123"
        preview={mockPreview}
        onAccepted={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByRole("dialog")).toBeDefined();
    expect(screen.getByText(/Dr\. Smith invited you to collaborate/)).toBeDefined();
    expect(screen.getByText("RC Filter Schematic")).toBeDefined();
    expect(screen.getByText("editor")).toBeDefined();
  });

  it("calls acceptInvitation and triggers onAccepted when Accept is clicked", async () => {
    const onAccepted = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(invitationsApi, "acceptInvitation").mockResolvedValue({
      workspace_id: "ws_123",
      target_project_id: "proj_456",
      role: "editor",
      accepted_at: "2026-01-01",
    });

    render(
      <InvitationAcceptModal
        open={true}
        token="tok_123"
        preview={mockPreview}
        onAccepted={onAccepted}
        onCancel={vi.fn()}
      />
    );

    const acceptBtn = screen.getByRole("button", { name: "Accept & Open" });
    fireEvent.click(acceptBtn);

    await waitFor(() => {
      expect(invitationsApi.acceptInvitation).toHaveBeenCalledWith("tok_123");
      expect(onAccepted).toHaveBeenCalledWith("proj_456", "ws_123");
    });
  });
});
