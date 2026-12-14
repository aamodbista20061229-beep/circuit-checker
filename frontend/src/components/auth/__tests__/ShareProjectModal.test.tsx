import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ShareProjectModal } from "../ShareProjectModal";
import * as invitationsApi from "../../../api/invitationsApi";
import * as projectSyncService from "../../../services/projectSyncService";
import { createEmptyCircuitDocument } from "../../../utils/circuitAdapter";
import type { ProjectDocument } from "../../../types/project";

describe("ShareProjectModal", () => {
  const fallback = createEmptyCircuitDocument();
  const baseDoc: ProjectDocument = {
    schema_version: "1.0",
    project: { id: "p1", name: "Filter Circuit", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
    circuit: fallback,
    presentation: { groups: [] },
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("does not render when open is false", () => {
    render(
      <ShareProjectModal
        open={false}
        projectDoc={baseDoc}
        onClose={vi.fn()}
        onProjectUpdated={vi.fn()}
      />
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders modal with local-only warning if project is not published", () => {
    render(
      <ShareProjectModal
        open={true}
        projectDoc={baseDoc}
        onClose={vi.fn()}
        onProjectUpdated={vi.fn()}
      />
    );

    expect(screen.getByRole("dialog")).toBeDefined();
    expect(screen.getByText(/stored locally in your browser/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Generate Share Link" })).toBeDefined();
  });

  it("publishes project and generates share link with secret token in hash", async () => {
    const onProjectUpdated = vi.fn();
    const publishedDoc: ProjectDocument = {
      ...baseDoc,
      sync: {
        backendProjectId: "remote_proj_123",
        workspaceId: "ws_456",
        backendRevision: 1,
        effectiveRole: "owner",
        lastSyncedAt: "2026-01-01",
      },
    };

    vi.spyOn(projectSyncService, "publishProject").mockResolvedValue(publishedDoc);
    vi.spyOn(invitationsApi, "createProjectInvitation").mockResolvedValue({
      invitation_id: "inv_123",
      invitation_token: "secret_token_abc789",
      workspace_id: "ws_456",
      target_project_id: "remote_proj_123",
      role: "editor",
      expires_at: "2026-01-08",
      max_uses: null,
      created_at: "2026-01-01",
    });

    render(
      <ShareProjectModal
        open={true}
        projectDoc={baseDoc}
        onClose={vi.fn()}
        onProjectUpdated={onProjectUpdated}
      />
    );

    const generateBtn = screen.getByRole("button", { name: "Generate Share Link" });
    fireEvent.click(generateBtn);

    await waitFor(() => {
      expect(projectSyncService.publishProject).toHaveBeenCalledTimes(1);
      expect(invitationsApi.createProjectInvitation).toHaveBeenCalledWith(
        "remote_proj_123",
        expect.objectContaining({ role: "editor", expiry_days: 7 })
      );
      expect(screen.getByDisplayValue(/#invite=secret_token_abc789/)).toBeDefined();
      expect(screen.getByRole("button", { name: "Copy" })).toBeDefined();
    });
  });
});
