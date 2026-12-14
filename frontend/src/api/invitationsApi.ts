import { apiFetch } from "./client";
import type {
  InvitationAcceptRequest,
  InvitationAcceptResult,
  InvitationCreateRequest,
  InvitationCreateResponse,
  InvitationPreview,
  InvitationPreviewRequest,
} from "../auth/types";

/**
 * Publicly preview invitation details without accepting.
 * Exclusively uses POST with the raw secret token in the request body to prevent
 * access-log token leaks. Never uses the legacy GET path.
 */
export async function previewInvitation(token: string): Promise<InvitationPreview> {
  const payload: InvitationPreviewRequest = { token };
  return apiFetch<InvitationPreview>("/api/v1/invitations/preview", {
    method: "POST",
    skipAuth: true,
    body: JSON.stringify(payload),
  });
}

/**
 * Atomically accept an invitation link and join the target project or workspace.
 */
export async function acceptInvitation(token: string): Promise<InvitationAcceptResult> {
  const payload: InvitationAcceptRequest = { token };
  return apiFetch<InvitationAcceptResult>("/api/v1/invitations/accept", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * Create a project-scoped invitation link.
 */
export async function createProjectInvitation(
  projectId: string,
  request: InvitationCreateRequest,
): Promise<InvitationCreateResponse> {
  return apiFetch<InvitationCreateResponse>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/invitations`,
    {
      method: "POST",
      body: JSON.stringify(request),
    },
  );
}

/**
 * Create a workspace-wide invitation link (Owner only).
 */
export async function createWorkspaceInvitation(
  workspaceId: string,
  request: InvitationCreateRequest,
): Promise<InvitationCreateResponse> {
  return apiFetch<InvitationCreateResponse>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
    {
      method: "POST",
      body: JSON.stringify(request),
    },
  );
}

/**
 * Revoke an existing invitation by ID.
 */
export async function revokeInvitation(invitationId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/invitations/${encodeURIComponent(invitationId)}`, {
    method: "DELETE",
  });
}
