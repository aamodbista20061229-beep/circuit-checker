"""Pydantic schemas for the Circuit Builder AI Agent REST API and WebSocket events."""

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

from app.schemas.circuit import CircuitDocument


class GuestAgentTaskCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    circuit: CircuitDocument
    goal: str = Field(min_length=1, max_length=2000)


class ProjectAgentTaskCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goal: str = Field(min_length=1, max_length=2000)
    base_revision: Optional[int] = None


class AgentTaskResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task_id: str
    project_id: Optional[str] = None
    status: str
    goal: str
    base_revision: Optional[int] = None
    ticket: Optional[str] = None
    plan: Optional[Any] = None
    summary: Optional[str] = None
    diff: Optional[Dict[str, Any]] = None
    error_code: Optional[str] = None
    error_message: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class ApplyAgentTaskResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task_id: str
    status: str
    resulting_doc: Optional[CircuitDocument] = None
    revision: Optional[int] = None
    summary: str


class RollbackAgentTaskResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task_id: str
    status: str
    revision: int
    summary: str


class AgentTicketResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ticket: str
    expires_in: int
