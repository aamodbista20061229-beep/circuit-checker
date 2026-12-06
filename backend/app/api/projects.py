"""Workspace-scoped project CRUD endpoints with atomic revision snapshots."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.workspaces import require_workspace
from app.core.exceptions import AppError
from app.db.models import Project, ProjectRevision, Workspace
from app.db.session import get_db
from app.schemas.api import (
    ProjectCreateRequest,
    ProjectResponse,
    ProjectSummaryResponse,
    ProjectUpdateRequest,
)
from app.schemas.circuit import CircuitDocument

projects_router = APIRouter(prefix="/projects", tags=["projects"])


def get_owned_project(
    project_id: str,
    workspace: Workspace,
    db: Session,
) -> Project:
    """Fetch a project and enforce workspace ownership."""
    project = db.query(Project).filter(Project.id == project_id).one_or_none()
    if project is None or project.workspace_id != workspace.id:
        raise AppError(
            status_code=404,
            code="PROJECT_NOT_FOUND",
            message=f"Project '{project_id}' was not found.",
        )
    return project


def _to_project_response(project: Project) -> ProjectResponse:
    return ProjectResponse(
        id=project.id,
        workspace_id=project.workspace_id,
        name=project.name,
        description=project.description,
        current_revision=project.current_revision,
        circuit=CircuitDocument.model_validate_json(project.circuit_json),
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


@projects_router.post("", response_model=ProjectResponse, status_code=201)
def create_project(
    payload: ProjectCreateRequest,
    workspace: Workspace = Depends(require_workspace),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Atomically create a project and its initial revision 1 snapshot."""
    circuit_json = payload.circuit.model_dump_json()
    now = datetime.now(timezone.utc)
    project = Project(
        workspace_id=workspace.id,
        name=payload.name,
        description=payload.description,
        current_revision=1,
        circuit_json=circuit_json,
        created_at=now,
        updated_at=now,
    )
    db.add(project)
    db.flush()

    rev = ProjectRevision(
        project_id=project.id,
        revision=1,
        circuit_json=circuit_json,
        created_at=now,
    )
    db.add(rev)
    db.commit()
    db.refresh(project)
    return _to_project_response(project)


@projects_router.get("", response_model=list[ProjectSummaryResponse])
def list_projects(
    workspace: Workspace = Depends(require_workspace),
    db: Session = Depends(get_db),
) -> list[ProjectSummaryResponse]:
    """List all projects belonging to the authenticated workspace."""
    rows = (
        db.query(Project)
        .filter(Project.workspace_id == workspace.id)
        .order_by(Project.created_at.asc())
        .all()
    )
    return [
        ProjectSummaryResponse(
            id=p.id,
            workspace_id=p.workspace_id,
            name=p.name,
            description=p.description,
            current_revision=p.current_revision,
            created_at=p.created_at,
            updated_at=p.updated_at,
        )
        for p in rows
    ]


@projects_router.get("/{project_id}", response_model=ProjectResponse)
def get_project(
    project_id: str,
    workspace: Workspace = Depends(require_workspace),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    project = get_owned_project(project_id, workspace, db)
    return _to_project_response(project)


@projects_router.put("/{project_id}", response_model=ProjectResponse)
def update_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    workspace: Workspace = Depends(require_workspace),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Atomically update a project and create an immutable revision snapshot."""
    project = get_owned_project(project_id, workspace, db)
    if payload.expected_revision != project.current_revision:
        raise AppError(
            status_code=409,
            code="REVISION_CONFLICT",
            message=(
                f"Expected revision {payload.expected_revision}, "
                f"but current revision is {project.current_revision}."
            ),
        )

    new_rev = project.current_revision + 1
    circuit_json = payload.circuit.model_dump_json()
    now = datetime.now(timezone.utc)

    if payload.name is not None:
        project.name = payload.name
    if payload.description is not None:
        project.description = payload.description
    project.current_revision = new_rev
    project.circuit_json = circuit_json
    project.updated_at = now

    rev_snapshot = ProjectRevision(
        project_id=project.id,
        revision=new_rev,
        circuit_json=circuit_json,
        created_at=now,
    )
    db.add(rev_snapshot)
    db.commit()
    db.refresh(project)
    return _to_project_response(project)


@projects_router.delete("/{project_id}", status_code=204)
def delete_project(
    project_id: str,
    workspace: Workspace = Depends(require_workspace),
    db: Session = Depends(get_db),
) -> Response:
    project = get_owned_project(project_id, workspace, db)
    db.delete(project)
    db.commit()
    return Response(status_code=204)
