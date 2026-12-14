export interface SessionInfo {
  session_id: string;
  display_name: string;
  is_legacy: boolean;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
}

export interface GuestSessionResponse {
  session_token: string;
  session: SessionInfo;
  default_workspace_id: string;
}

export interface SessionRotateResponse {
  session_token: string;
  session: SessionInfo;
}

export interface SessionUpdateRequest {
  display_name: string;
}

export type InvitationRole = "editor" | "viewer";

export interface InvitationPreviewRequest {
  token: string;
}

export interface InvitationPreview {
  workspace_id: string;
  workspace_name: string;
  target_project_id: string | null;
  project_name: string | null;
  inviter_display_name: string | null;
  role: string;
  expires_at: string;
}

export interface InvitationAcceptRequest {
  token: string;
}

export interface InvitationAcceptResult {
  workspace_id: string;
  target_project_id: string | null;
  role: string;
  accepted_at: string;
}

export interface InvitationCreateRequest {
  role: InvitationRole;
  target_project_id?: string | null;
  expiry_days?: number | null;
  max_uses?: number | null;
}

export interface InvitationCreateResponse {
  invitation_id: string;
  invitation_token: string;
  workspace_id: string;
  target_project_id: string | null;
  role: string;
  expires_at: string;
  max_uses: number | null;
  created_at: string;
}

export type SessionBroadcastMessage =
  | { type: "SESSION_ROTATED"; rotationId: string }
  | { type: "SESSION_REVOKED" }
  | { type: "SESSION_UPDATED" };

export interface UserInfo {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
}

export interface AuthTokenResponse {
  session_id: string;
  token: string;
  display_name: string;
  expires_at: string;
  user: UserInfo;
  claimable_projects_count?: number;
}

export interface UserRegisterPayload {
  email: string;
  password: string;
  display_name: string;
  guest_session_token?: string | null;
}

export interface UserLoginPayload {
  email: string;
  password: string;
  guest_session_token?: string | null;
}
