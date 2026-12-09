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


class ProjectSummaryResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    workspace_id: str
    name: str
    description: str | None
    current_revision: int
    created_at: datetime
    updated_at: datetime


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
