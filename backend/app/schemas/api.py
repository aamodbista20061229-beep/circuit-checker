"""REST API v1 request and response schemas for workspaces, projects, validation, and simulation."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.circuit import AnalysisConfig, AnalysisMode, CircuitDocument


class WorkspaceCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)


class WorkspaceCreateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workspace_id: str
    name: str
    owner_type: str
    workspace_token: str
    created_at: datetime


class ProjectCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    circuit: CircuitDocument


class ProjectUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    circuit: CircuitDocument
    expected_revision: int = Field(ge=1)
    op_id: str | None = None
    client_id: str | None = None


class ProjectSummaryResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    workspace_id: str
    name: str
    description: str | None
    current_revision: int
    created_at: datetime
    updated_at: datetime
    role: str | None = None


class ProjectResponse(ProjectSummaryResponse):
    circuit: CircuitDocument


class DiagnosticItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    severity: Literal["error", "warning", "info"]
    message: str
    component_ids: list[str]
    node_ids: list[str]
    metadata: dict[str, Any] = Field(default_factory=dict)


class ReadinessResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dc: bool
    ac: bool
    transient: bool


class ValidationResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    circuit_id: str
    is_valid: bool
    readiness: ReadinessResponse
    diagnostics: list[DiagnosticItem]


class ValidateCircuitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    circuit: CircuitDocument


class SimulateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: int | None = Field(default=None, ge=1)
    analysis_override: AnalysisConfig | None = None
    verify_with_ngspice: bool = False


class SimulateCircuitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    circuit: CircuitDocument
    analysis: AnalysisConfig
    engine: str = Field(default="mna")


class SimulationResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: str
    project_id: str | None = None
    revision: int | None = None
    mode: AnalysisMode
    status: Literal["completed", "failed"]
    result: dict[str, Any] | None = None
    error: dict[str, Any] | None = None
    verification: dict[str, Any] | None = None
    created_at: datetime


# ==========================================
# Task 15 Schemas: Sessions & Invitations
# ==========================================


class GuestSessionCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(default=None, max_length=50)


class SessionResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: str
    display_name: str
    is_legacy: bool
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime


class GuestSessionResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_token: str
    session: SessionResponse
    default_workspace_id: str


class SessionUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str = Field(min_length=1, max_length=50)


class SessionRotateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_token: str
    session: SessionResponse


class InvitationCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["editor", "viewer"] = "editor"
    target_project_id: str | None = None
    expiry_days: int | None = Field(default=7, ge=1, le=90)
    max_uses: int | None = Field(default=None, ge=1)


class InvitationCreateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    invitation_id: str
    invitation_token: str
    workspace_id: str
    target_project_id: str | None
    role: str
    expires_at: datetime
    max_uses: int | None
    created_at: datetime


class InvitationPreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=10)


class InvitationPreviewResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workspace_id: str
    workspace_name: str
    target_project_id: str | None
    project_name: str | None
    inviter_display_name: str | None
    role: str
    expires_at: datetime


class InvitationAcceptRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=10)


class InvitationAcceptResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workspace_id: str
    target_project_id: str | None
    role: str
    accepted_at: datetime


class InvitationSummaryResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    workspace_id: str
    target_project_id: str | None
    role: str
    expires_at: datetime
    max_uses: int | None
    use_count: int
    is_revoked: bool
    created_at: datetime


class WebSocketTicketResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ticket: str
    expires_in: int


class OperationReconcileResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: str
    revision: int | None = None
    error_code: str | None = None
    cancellation_requested: bool | None = None


class OperationSubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    op_id: str
    base_revision: int = Field(ge=1)
    client_id: str
    op_type: str
    payload: dict[str, Any]
    inverse_payload: dict[str, Any] | None = None
    preconditions: dict[str, Any] | None = None


class UserRegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=8, max_length=256)
    display_name: str = Field(min_length=1, max_length=100)
    guest_session_token: str | None = None


class UserLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=256)
    guest_session_token: str | None = None


class UserResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    email: str
    display_name: str
    created_at: datetime


class AuthTokenResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: str
    token: str
    display_name: str
    expires_at: datetime
    user: UserResponse
    claimable_projects_count: int = 0


class ClaimProjectsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    guest_session_token: str = Field(min_length=10)


class ClaimedProjectSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    original_name: str
    revision: int


class ClaimProjectsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    claimed_count: int
    projects: list[ClaimedProjectSummary]


class ProjectRenameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
