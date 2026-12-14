import { apiFetch } from "./client";
import type { CircuitDocument } from "../types/circuit";

export interface ProjectCreateRequest {
  name: string;
  description?: string;
  circuit: CircuitDocument;
}

export interface ProjectUpdateRequest {
  name?: string;
  description?: string;
  circuit: CircuitDocument;
  expected_revision: number;
  op_id?: string;
  client_id?: string;
}

export interface ProjectSummaryResponse {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  current_revision: number;
  created_at: string;
  updated_at: string;
  role?: string | null;
}

export interface ProjectResponse extends ProjectSummaryResponse {
  circuit: CircuitDocument;
}

/**
 * Creates a new project in the specified workspace or default workspace of current session.
 */
export async function createProject(
  payload: ProjectCreateRequest,
  workspaceId?: string
): Promise<ProjectResponse> {
  const query = workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : "";
  return apiFetch<ProjectResponse>(`/api/v1/projects${query}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * Lists projects in workspace or accessible to session.
 */
export async function listProjects(workspaceId?: string): Promise<ProjectSummaryResponse[]> {
  const query = workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : "";
  return apiFetch<ProjectSummaryResponse[]>(`/api/v1/projects${query}`, {
    method: "GET",
  });
}

/**
 * Retrieves a single project by ID.
 */
export async function getProject(projectId: string): Promise<ProjectResponse> {
  return apiFetch<ProjectResponse>(`/api/v1/projects/${encodeURIComponent(projectId)}`, {
    method: "GET",
  });
}

/**
 * Updates a project (and creates a revision snapshot atomically).
 * If expected_revision is supplied and does not match current_revision,
 * the backend returns HTTP 409 Conflict.
 */
export async function updateProject(
  projectId: string,
  payload: ProjectUpdateRequest
): Promise<ProjectResponse> {
  return apiFetch<ProjectResponse>(`/api/v1/projects/${encodeURIComponent(projectId)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

/**
 * Deletes a project.
 */
export async function deleteProject(projectId: string): Promise<void> {
  await apiFetch<void>(`/api/v1/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });
}

export interface ClaimedProjectSummary {
  id: string;
  name: string;
  original_name: string;
  revision: number;
}

export interface ClaimProjectsResponse {
  claimed_count: number;
  projects: ClaimedProjectSummary[];
}

/**
 * Claims all projects from a guest session into the authenticated user's workspace.
 */
export async function claimGuestProjects(guestSessionToken: string): Promise<ClaimProjectsResponse> {
  return apiFetch<ClaimProjectsResponse>("/api/v1/projects/claim", {
    method: "POST",
    body: JSON.stringify({ guest_session_token: guestSessionToken }),
  });
}

/**
 * Renames a project display name.
 */
export async function renameProject(projectId: string, name: string): Promise<ProjectSummaryResponse> {
  return apiFetch<ProjectSummaryResponse>(`/api/v1/projects/${encodeURIComponent(projectId)}/rename`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export interface WebSocketTicketResponse {
  ticket: string;
  expires_in: number;
}

/**
 * Requests a single-use 30-second ticket to establish an authenticated WebSocket connection.
 */
export async function createWsTicket(projectId: string): Promise<WebSocketTicketResponse> {
  return apiFetch<WebSocketTicketResponse>(`/api/v1/projects/${encodeURIComponent(projectId)}/ws-ticket`, {
    method: "POST",
  });
}

export interface OperationReconcileResponse {
  status: string;
  revision?: number | null;
  error_code?: string | null;
  cancellation_requested?: boolean | null;
}

/**
 * Reconciles an in-flight or timed-out operation with the backend.
 */
export async function reconcileProjectOperation(
  projectId: string,
  opId: string
): Promise<OperationReconcileResponse> {
  return apiFetch<OperationReconcileResponse>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/operations/${encodeURIComponent(opId)}/reconcile`,
    {
      method: "POST",
    }
  );
}

/**
 * Selectively undoes a committed operation using its inverse patch.
 */
export async function undoProjectOperation(
  projectId: string,
  opId: string
): Promise<ProjectResponse> {
  return apiFetch<ProjectResponse>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/operations/${encodeURIComponent(opId)}/undo`,
    {
      method: "POST",
    }
  );
}

/**
 * Redoes an undone operation by re-applying its forward payload.
 */
export async function redoProjectOperation(
  projectId: string,
  opId: string
): Promise<ProjectResponse> {
  return apiFetch<ProjectResponse>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/operations/${encodeURIComponent(opId)}/redo`,
    {
      method: "POST",
    }
  );
}
