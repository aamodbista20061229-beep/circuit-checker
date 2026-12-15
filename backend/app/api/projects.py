"""Workspace-scoped and session-scoped project CRUD endpoints with atomic revision snapshots."""

from datetime import datetime, timezone
import json
import logging
import secrets
import time
import uuid

from fastapi import APIRouter, Depends, Header, Query, Response, WebSocket, WebSocketDisconnect
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.auth import _transfer_guest_projects_internal
from app.api.workspaces import require_workspace
from app.core.auth import (
    ROLE_HIERARCHY,
    RoleName,
    generate_secure_token,
    get_current_session,
    get_effective_project_role,
    get_effective_workspace_role,
    hash_token,
)
from app.core.canonical_json import canonical_json_dumps
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.db.models import (
    OperationRegistry,
    Project,
    ProjectMember,
    ProjectOperation,
    ProjectRevision,
    SessionModel,
    SimulationRun,
    User,
    UserActionHistory,
    Workspace,
    WorkspaceMember,
    _new_uuid,
    _utcnow,
)
from app.db.session import get_db, get_session_factory
from app.schemas.api import (
    ClaimProjectsRequest,
    ClaimProjectsResponse,
    OperationReconcileResponse,
    ProjectCreateRequest,
    ProjectRenameRequest,
    ProjectResponse,
    ProjectSummaryResponse,
    ProjectUpdateRequest,
    WebSocketTicketResponse,
)
from app.schemas.circuit import CircuitDocument
from app.services.cas_worker import async_execute_cas_mutation
from app.services.circuit_diff import (
    build_redo_preconditions,
    build_undo_preconditions,
    compute_circuit_semantic_diff,
    invert_semantic_diff,
)
from app.services.collaboration_manager import (
    ProjectWebSocketSession,
    collaboration_manager,
)
from app.services.operation_service import reconcile_operation, register_operation

logger = logging.getLogger("circuit_checker.projects")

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


def authorize_project_access(
    project_id: str,
    required_role: RoleName,
    authorization: str | None = None,
    x_session_token: str | None = None,
    x_workspace_token: str | None = None,
    db: Session = None,
) -> tuple[RoleName, Project]:
    """
    Authorize access to a project enforcing RBAC.
    If X-Workspace-Token is provided, falls back to legacy capability token authorization (owner).
    For modern sessions, evaluates R_eff = max(R_W, R_P).
    Returns (effective_role, project). If unauthorized, raises 403 or 404.
    """
    if x_workspace_token is not None:
        workspace = require_workspace(x_workspace_token=x_workspace_token, db=db)
        project = get_owned_project(project_id, workspace, db)
        return "owner", project

    session = get_current_session(
        authorization=authorization,
        x_session_token=x_session_token,
        x_workspace_token=None,
        db=db,
    )
    eff_role, project = get_effective_project_role(session, project_id, db)
    if ROLE_HIERARCHY.get(eff_role, 0) < ROLE_HIERARCHY.get(required_role, 0):
        raise AppError(
            status_code=403,
            code="INSUFFICIENT_PERMISSIONS",
            message=f"Action requires '{required_role}' permissions, but your role is '{eff_role}'.",
        )
    return eff_role, project


def require_project_viewer(
    project_id: str,
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    x_workspace_token: str | None = Header(default=None, alias="X-Workspace-Token"),
    db: Session = Depends(get_db),
) -> tuple[RoleName, Project]:
    return authorize_project_access(
        project_id=project_id,
        required_role="viewer",
        authorization=authorization if isinstance(authorization, str) else None,
        x_session_token=x_session_token if isinstance(x_session_token, str) else None,
        x_workspace_token=x_workspace_token if isinstance(x_workspace_token, str) else None,
        db=db,
    )


def require_project_editor(
    project_id: str,
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    x_workspace_token: str | None = Header(default=None, alias="X-Workspace-Token"),
    db: Session = Depends(get_db),
) -> tuple[RoleName, Project]:
    return authorize_project_access(
        project_id=project_id,
        required_role="editor",
        authorization=authorization if isinstance(authorization, str) else None,
        x_session_token=x_session_token if isinstance(x_session_token, str) else None,
        x_workspace_token=x_workspace_token if isinstance(x_workspace_token, str) else None,
        db=db,
    )


def require_project_owner(
    project_id: str,
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    x_workspace_token: str | None = Header(default=None, alias="X-Workspace-Token"),
    db: Session = Depends(get_db),
) -> tuple[RoleName, Project]:
    return authorize_project_access(
        project_id=project_id,
        required_role="owner",
        authorization=authorization if isinstance(authorization, str) else None,
        x_session_token=x_session_token if isinstance(x_session_token, str) else None,
        x_workspace_token=x_workspace_token if isinstance(x_workspace_token, str) else None,
        db=db,
    )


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
    workspace_id: str | None = None,
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    x_workspace_token: str | None = Header(default=None, alias="X-Workspace-Token"),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Atomically create a project and its initial revision 1 snapshot."""
    auth_val = authorization if isinstance(authorization, str) else None
    sess_val = x_session_token if isinstance(x_session_token, str) else None
    ws_val = x_workspace_token if isinstance(x_workspace_token, str) else None
    session = None

    if ws_val is not None:
        workspace = require_workspace(x_workspace_token=ws_val, db=db)
    else:
        session = get_current_session(
            authorization=auth_val,
            x_session_token=sess_val,
            x_workspace_token=None,
            db=db,
        )
        if workspace_id is not None:
            eff_role, workspace = get_effective_workspace_role(session, workspace_id, db)
            if ROLE_HIERARCHY.get(eff_role, 0) < ROLE_HIERARCHY["editor"]:
                raise AppError(
                    status_code=403,
                    code="INSUFFICIENT_PERMISSIONS",
                    message="You must have at least editor role in the workspace to create projects.",
                )
        else:
            workspace = require_workspace(authorization=auth_val, x_session_token=sess_val, db=db)
            eff_role, _ = get_effective_workspace_role(session, workspace.id, db)
            if ROLE_HIERARCHY.get(eff_role, 0) < ROLE_HIERARCHY["editor"]:
                raise AppError(
                    status_code=403,
                    code="INSUFFICIENT_PERMISSIONS",
                    message="You must have at least editor role in the workspace to create projects.",
                )

    circuit_dict = payload.circuit.model_dump()
    circuit_json = canonical_json_dumps(circuit_dict)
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

    init_op_id = str(uuid.uuid4())
    user_id = session.id if session else None
    op = ProjectOperation(
        op_id=init_op_id,
        project_id=project.id,
        revision=1,
        user_id=user_id,
        client_id="system_init",
        op_type="project_init",
        payload_json=circuit_json,
        inverse_payload_json=None,
        preconditions_json=None,
        undone_by_op_id=None,
        created_at=now,
    )
    db.add(op)

    reg = OperationRegistry(
        op_id=init_op_id,
        project_id=project.id,
        client_id="system_init",
        base_revision=0,
        status="COMMITTED",
        result_revision=1,
        error_code=None,
        created_at=now,
        updated_at=now,
    )
    db.add(reg)

    if user_id:
        act = UserActionHistory(
            project_id=project.id,
            user_id=user_id,
            op_id=init_op_id,
            branch_id="main",
            sequence_number=1,
            state="active",
            created_at=now,
        )
        db.add(act)

    db.commit()
    db.refresh(project)
    return _to_project_response(project)


@projects_router.get("", response_model=list[ProjectSummaryResponse])
def list_projects(
    workspace_id: str | None = None,
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    x_workspace_token: str | None = Header(default=None, alias="X-Workspace-Token"),
    db: Session = Depends(get_db),
) -> list[ProjectSummaryResponse]:
    """
    List projects accessible to the authenticated workspace or session.
    If X-Workspace-Token is provided: filter by that workspace.
    If Session Token is provided: return projects accessible via workspace or direct project membership.
    """
    auth_val = authorization if isinstance(authorization, str) else None
    sess_val = x_session_token if isinstance(x_session_token, str) else None
    ws_val = x_workspace_token if isinstance(x_workspace_token, str) else None
    session = None

    if ws_val is not None:
        workspace = require_workspace(x_workspace_token=ws_val, db=db)
        rows = (
            db.query(Project)
            .filter(Project.workspace_id == workspace.id)
            .order_by(Project.created_at.asc())
            .all()
        )
    else:
        session = get_current_session(
            authorization=auth_val,
            x_session_token=sess_val,
            x_workspace_token=None,
            db=db,
        )
        user_ws_ids = [
            wm.workspace_id
            for wm in db.query(WorkspaceMember.workspace_id).filter_by(session_id=session.id).all()
        ]
        guest_owned_workspaces = [
            w.id
            for w in db.query(Workspace.id)
            .filter(Workspace.owner_type == "guest", Workspace.owner_id == session.id)
            .all()
        ]
        user_ws_ids = list(set(user_ws_ids + guest_owned_workspaces))
        if session.user_id:
            user_owned_workspaces = [
                w.id
                for w in db.query(Workspace.id)
                .filter(Workspace.owner_type == "user", Workspace.owner_id == session.user_id)
                .all()
            ]
            user_ws_ids = list(set(user_ws_ids + user_owned_workspaces))

        user_proj_ids = [
            pm.project_id
            for pm in db.query(ProjectMember.project_id).filter_by(session_id=session.id).all()
        ]
        if session.user_id:
            user_session_ids = [
                s[0]
                for s in db.query(SessionModel.id)
                .filter(SessionModel.user_id == session.user_id)
                .all()
            ]
            if user_session_ids:
                other_proj_ids = [
                    pm.project_id
                    for pm in db.query(ProjectMember.project_id)
                    .filter(ProjectMember.session_id.in_(user_session_ids))
                    .all()
                ]
                user_proj_ids = list(set(user_proj_ids + other_proj_ids))

        conditions = []
        if user_ws_ids:
            conditions.append(Project.workspace_id.in_(user_ws_ids))
        if user_proj_ids:
            conditions.append(Project.id.in_(user_proj_ids))

        if not conditions:
            rows = []
        else:
            query = db.query(Project).filter(or_(*conditions))
            if workspace_id:
                query = query.filter(Project.workspace_id == workspace_id)
            rows = query.order_by(Project.created_at.asc()).all()

    result = []
    for p in rows:
        proj_role = "owner"
        if session is not None:
            try:
                eff_role, _ = get_effective_project_role(session, p.id, db)
                proj_role = eff_role
            except Exception:
                proj_role = "viewer"
        result.append(
            ProjectSummaryResponse(
                id=p.id,
                workspace_id=p.workspace_id,
                name=p.name,
                description=p.description,
                current_revision=p.current_revision,
                created_at=p.created_at,
                updated_at=p.updated_at,
                role=proj_role,
            )
        )
    return result


@projects_router.post("/claim", response_model=ClaimProjectsResponse)
def claim_guest_projects(
    payload: ClaimProjectsRequest,
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> ClaimProjectsResponse:
    """
    Safely and transactionally claim all projects from a guest session into the authenticated user's workspace.
    """
    if not current_session.user_id:
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="You must be logged into a registered user account to claim guest projects.",
        )

    user = db.query(User).filter(User.id == current_session.user_id).one_or_none()
    if user is None:
        raise AppError(
            status_code=401,
            code="USER_NOT_FOUND",
            message="User account was not found.",
        )

    target_ws = (
        db.query(Workspace)
        .filter(Workspace.owner_type == "user", Workspace.owner_id == user.id)
        .first()
    )
    if target_ws is None:
        now = _utcnow()
        target_ws = Workspace(
            id=_new_uuid(),
            name=f"{user.display_name}'s Workspace",
            owner_type="user",
            owner_id=user.id,
            token_hash=hash_token(generate_secure_token()),
            created_at=now,
        )
        db.add(target_ws)
        db.flush()

    guest_token_hash = hash_token(payload.guest_session_token.strip())
    guest_session = (
        db.query(SessionModel)
        .filter(SessionModel.token_hash == guest_token_hash)
        .one_or_none()
    )
    if guest_session is None:
        raise AppError(
            status_code=404,
            code="SESSION_NOT_FOUND",
            message="The provided guest session token was not found.",
        )

    if guest_session.user_id is not None and guest_session.user_id != user.id:
        raise AppError(
            status_code=403,
            code="ALREADY_CLAIMED",
            message="This guest session has already been claimed by another account.",
        )

    if guest_session.is_revoked and guest_session.user_id != user.id:
        raise AppError(
            status_code=400,
            code="INVALID_GUEST_SESSION",
            message="The provided guest session is invalid or revoked.",
        )

    claimed = _transfer_guest_projects_internal(
        guest_session, user, target_ws, db, target_session=current_session
    )
    db.commit()

    return ClaimProjectsResponse(
        claimed_count=len(claimed),
        projects=claimed,
    )


@projects_router.patch("/{project_id}/rename", response_model=ProjectSummaryResponse)
def rename_project(
    project_id: str,
    payload: ProjectRenameRequest,
    auth_tuple: tuple[RoleName, Project] = Depends(require_project_editor),
    db: Session = Depends(get_db),
) -> ProjectSummaryResponse:
    """Update project display name."""
    eff_role, project = auth_tuple
    new_name = payload.name.strip()
    if not new_name:
        raise AppError(
            status_code=400,
            code="INVALID_NAME",
            message="Project name cannot be empty.",
        )

    project.name = new_name
    now = _utcnow()
    project.updated_at = now

    # Also update metadata in circuit_json if present
    try:
        doc = json.loads(project.circuit_json)
        doc.setdefault("metadata", {})["name"] = new_name
        project.circuit_json = canonical_json_dumps(doc)
    except Exception:
        pass

    db.commit()
    db.refresh(project)
    return ProjectSummaryResponse(
        id=project.id,
        workspace_id=project.workspace_id,
        name=project.name,
        description=project.description,
        current_revision=project.current_revision,
        created_at=project.created_at,
        updated_at=project.updated_at,
        role=eff_role,
    )


@projects_router.delete("/{project_id}", status_code=204)
def delete_project(
    project_id: str,
    auth_tuple: tuple[RoleName, Project] = Depends(require_project_owner),
    db: Session = Depends(get_db),
) -> Response:
    """Delete a project and its cascade dependencies (revisions, operations, runs)."""
    _, project = auth_tuple
    db.delete(project)
    db.commit()
    return Response(status_code=204)


@projects_router.get("/{project_id}", response_model=ProjectResponse)
def get_project(
    auth_tuple: tuple[RoleName, Project] = Depends(require_project_viewer),
) -> ProjectResponse:
    _, project = auth_tuple
    return _to_project_response(project)


@projects_router.put("/{project_id}", response_model=ProjectResponse)
async def update_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    auth_tuple: tuple[RoleName, Project] = Depends(require_project_editor),
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Atomically update a project with CAS concurrency and semantic diff snapshot."""
    _, project = auth_tuple
    if payload.expected_revision != project.current_revision:
        raise AppError(
            status_code=409,
            code="REVISION_CONFLICT",
            message=(
                f"Expected revision {payload.expected_revision}, "
                f"but current revision is {project.current_revision}."
            ),
        )

    op_id = payload.op_id or str(uuid.uuid4())
    client_id = payload.client_id or "rest_client"

    user_id = None
    try:
        session = get_current_session(authorization=authorization, x_session_token=x_session_token, db=db)
        if session:
            user_id = session.id
    except Exception:
        pass

    # Phase 1: Register operation
    status, res_rev, err = register_operation(
        db, op_id, project.id, client_id, payload.expected_revision
    )
    if status == "COMMITTED":
        db.refresh(project)
        return _to_project_response(project)
    if status == "REJECTED":
        raise AppError(
            status_code=409,
            code=err or "OPERATION_REJECTED",
            message=f"Operation {op_id} was previously rejected: {err}.",
        )

    # Compute forward semantic diff and inverse patch
    old_doc = json.loads(project.circuit_json)
    new_doc = json.loads(payload.circuit.model_dump_json())
    if payload.name is not None:
        new_doc.setdefault("metadata", {})["name"] = payload.name
    if payload.description is not None:
        new_doc.setdefault("metadata", {})["description"] = payload.description

    forward_diff = compute_circuit_semantic_diff(old_doc, new_doc)
    inverse_diff = invert_semantic_diff(forward_diff)
    undo_preconditions = build_undo_preconditions(forward_diff, new_doc)

    # Phase 2: Execute CAS mutation
    res = await async_execute_cas_mutation(
        op_id=op_id,
        project_id=project.id,
        base_revision=payload.expected_revision,
        user_id=user_id,
        client_id=client_id,
        op_type="rest_document_replacement",
        payload=new_doc,
        inverse_payload=inverse_diff,
        forward_payload=forward_diff,
        preconditions=undo_preconditions,
    )

    if not res.success:
        raise AppError(
            status_code=res.status_code,
            code=res.error_code or "MUTATION_FAILED",
            message=res.error_message or "Failed to apply project mutation.",
        )

    # Broadcast revision update to active collaboration room members
    collaboration_manager.broadcast_to_room(
        str(project.id),
        {
            "type": "revision_update",
            "project_id": str(project.id),
            "current_revision": res.revision,
            "op_id": op_id,
        },
    )

    db.refresh(project)
    return _to_project_response(project)


@projects_router.post("/{project_id}/operations/{op_id}/reconcile", response_model=OperationReconcileResponse)
def reconcile_project_operation(
    project_id: str,
    op_id: str,
    auth_tuple: tuple[RoleName, Project] = Depends(require_project_editor),
    db: Session = Depends(get_db),
) -> OperationReconcileResponse:
    """Atomic reconciliation endpoint for in-flight or timed-out operations."""
    _, project = auth_tuple
    res = reconcile_operation(db, project.id, op_id)
    return OperationReconcileResponse(**res)


@projects_router.post("/{project_id}/operations/{op_id}/undo", response_model=ProjectResponse)
async def undo_project_operation(
    project_id: str,
    op_id: str,
    auth_tuple: tuple[RoleName, Project] = Depends(require_project_editor),
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Selectively undo a specific committed operation using its inverse patch and preconditions."""
    _, project = auth_tuple

    target_op = db.query(ProjectOperation).filter_by(op_id=op_id, project_id=project.id).one_or_none()
    if target_op is None:
        raise AppError(
            status_code=404,
            code="OPERATION_NOT_FOUND",
            message=f"Target operation '{op_id}' was not found in project ledger.",
        )
    if target_op.undone_by_op_id is not None:
        raise AppError(
            status_code=409,
            code="OPERATION_ALREADY_UNDONE",
            message=f"Operation '{op_id}' was already undone by '{target_op.undone_by_op_id}'.",
        )
    if not target_op.inverse_payload_json:
        raise AppError(
            status_code=400,
            code="OPERATION_NOT_UNDOABLE",
            message=f"Operation '{op_id}' has no recorded inverse patch.",
        )

    user_id = None
    try:
        session = get_current_session(authorization=authorization, x_session_token=x_session_token, db=db)
        if session:
            user_id = session.id
    except Exception:
        pass

    inverse_diff = json.loads(target_op.inverse_payload_json)
    preconditions = json.loads(target_op.preconditions_json) if target_op.preconditions_json else None
    undo_op_id = str(uuid.uuid4())

    register_operation(db, undo_op_id, project.id, "undo_client", project.current_revision)

    res = await async_execute_cas_mutation(
        op_id=undo_op_id,
        project_id=project.id,
        base_revision=project.current_revision,
        user_id=user_id,
        client_id="undo_client",
        op_type="undo_operation",
        payload=inverse_diff,
        inverse_payload=json.loads(target_op.payload_json) if target_op.payload_json else None,
        forward_payload=inverse_diff,
        preconditions=preconditions,
        target_undo_op_id=op_id,
    )

    if not res.success:
        raise AppError(
            status_code=res.status_code,
            code=res.error_code or "UNDO_FAILED",
            message=res.error_message or "Failed to undo target operation.",
        )

    collaboration_manager.broadcast_to_room(
        str(project.id),
        {
            "type": "revision_update",
            "project_id": str(project.id),
            "current_revision": res.revision,
            "op_id": undo_op_id,
            "undone_op_id": op_id,
        },
    )

    db.refresh(project)
    return _to_project_response(project)


@projects_router.post("/{project_id}/operations/{op_id}/redo", response_model=ProjectResponse)
async def redo_project_operation(
    project_id: str,
    op_id: str,
    auth_tuple: tuple[RoleName, Project] = Depends(require_project_editor),
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Redo a previously undone operation by re-applying its forward payload."""
    _, project = auth_tuple

    target_op = db.query(ProjectOperation).filter_by(op_id=op_id, project_id=project.id).one_or_none()
    if target_op is None:
        raise AppError(
            status_code=404,
            code="OPERATION_NOT_FOUND",
            message=f"Target operation '{op_id}' was not found in project ledger.",
        )
    if target_op.undone_by_op_id is None:
        raise AppError(
            status_code=409,
            code="OPERATION_NOT_UNDONE",
            message=f"Operation '{op_id}' is not in undone state.",
        )

    user_id = None
    try:
        session = get_current_session(authorization=authorization, x_session_token=x_session_token, db=db)
        if session:
            user_id = session.id
    except Exception:
        pass

    parsed_payload = json.loads(target_op.payload_json) if target_op.payload_json else None
    if parsed_payload and "components_added" in parsed_payload:
        redo_diff = parsed_payload
    elif target_op.inverse_payload_json:
        redo_diff = invert_semantic_diff(json.loads(target_op.inverse_payload_json))
    else:
        redo_diff = parsed_payload

    redo_preconditions = (
        build_redo_preconditions(redo_diff)
        if (redo_diff and isinstance(redo_diff, dict) and "components_added" in redo_diff)
        else None
    )
    redo_op_id = str(uuid.uuid4())

    register_operation(db, redo_op_id, project.id, "redo_client", project.current_revision)

    res = await async_execute_cas_mutation(
        op_id=redo_op_id,
        project_id=project.id,
        base_revision=project.current_revision,
        user_id=user_id,
        client_id="redo_client",
        op_type="redo_operation",
        payload=redo_diff,
        inverse_payload=json.loads(target_op.inverse_payload_json) if target_op.inverse_payload_json else None,
        forward_payload=redo_diff,
        preconditions=redo_preconditions,
        target_redo_op_id=op_id,
    )

    if not res.success:
        raise AppError(
            status_code=res.status_code,
            code=res.error_code or "REDO_FAILED",
            message=res.error_message or "Failed to redo target operation.",
        )

    collaboration_manager.broadcast_to_room(
        str(project.id),
        {
            "type": "revision_update",
            "project_id": str(project.id),
            "current_revision": res.revision,
            "op_id": redo_op_id,
            "redone_op_id": op_id,
        },
    )

    db.refresh(project)
    return _to_project_response(project)


@projects_router.post(
    "/{project_id}/ws-ticket",
    response_model=WebSocketTicketResponse,
    summary="Generate single-use WebSocket connection ticket",
)
def create_ws_ticket(
    project_id: str,
    authorization: str | None = Header(None),
    x_session_token: str | None = Header(None),
    db: Session = Depends(get_db),
) -> WebSocketTicketResponse:
    """Generate a single-use, 30-second connection ticket for WebSocket collaboration."""
    eff_role, project = authorize_project_access(
        project_id=project_id,
        required_role="viewer",
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )
    session = get_current_session(
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )
    user_name = session.display_name or f"Guest-{session.id[:6]}"

    raw_ticket, expires_in = collaboration_manager.ticket_store.create_ticket(
        project_id=str(project.id),
        session_id=str(session.id),
        user_id=getattr(session, "user_id", None),
        user_name=user_name,
        role=eff_role,
    )
    return WebSocketTicketResponse(ticket=raw_ticket, expires_in=expires_in)


@projects_router.websocket("/{project_id}/ws")
async def project_collaboration_ws(
    websocket: WebSocket,
    project_id: str,
    ticket: str | None = Query(None),
    client_instance_id: str | None = Query(None),
) -> None:
    """WebSocket endpoint for real-time collaboration with buffering handshake state machine."""
    settings = get_settings()

    # 1. Origin validation
    origin = websocket.headers.get("origin")
    if origin and settings.cors_origins != ["*"] and origin not in settings.cors_origins:
        await websocket.close(code=4003, reason="Forbidden origin")
        return

    # 2. Ticket validation
    raw_ticket = ticket or websocket.query_params.get("ticket")
    if not raw_ticket:
        await websocket.close(code=4001, reason="Missing ticket")
        return

    ticket_data = collaboration_manager.ticket_store.consume_ticket(raw_ticket, project_id)
    if not ticket_data:
        await websocket.close(code=4001, reason="Invalid or expired ticket")
        return

    # 3. Client instance identification
    cid = client_instance_id or websocket.query_params.get("client_instance_id") or secrets.token_hex(8)

    # 4. Accept WebSocket connection
    await websocket.accept()

    # 5. Initialize session in REGISTERED_BUFFERING state and register with room
    session = ProjectWebSocketSession(
        websocket=websocket,
        client_instance_id=cid,
        session_id=ticket_data.session_id,
        user_name=ticket_data.user_name,
        role=ticket_data.role,
        project_id=project_id,
    )
    session.start()
    await collaboration_manager.register_session(session)

    # 6. Fetch authoritative revision snapshot using a short-lived DB session
    factory = get_session_factory()
    with factory() as db:
        project = db.query(Project).filter(Project.id == project_id).one_or_none()
        current_rev = project.current_revision if project else 1
        latest_run = (
            db.query(SimulationRun)
            .filter(SimulationRun.project_id == project_id)
            .order_by(SimulationRun.created_at.desc())
            .first()
        )
        latest_sim_payload = None
        if latest_run:
            latest_sim_payload = {
                "run_id": latest_run.id,
                "circuit_revision": latest_run.revision,
                "mode": latest_run.mode,
                "status": latest_run.status,
                "completed_at": latest_run.created_at.isoformat(),
                "error": json.loads(latest_run.error_json) if latest_run.error_json else None,
            }

    presence_list = collaboration_manager.get_presence_list(project_id)

    snapshot_payload = {
        "type": "room_snapshot",
        "project_id": str(project_id),
        "current_revision": current_rev,
        "active_clients": presence_list,
        "latest_simulation": latest_sim_payload,
        "server_time": datetime.now(timezone.utc).isoformat(),
    }

    # 7. Complete handshake atomically: snapshot is guaranteed Frame #1, then staged peer events
    session.complete_handshake(snapshot_payload)

    # 8. Notify peer sessions of new participant
    collaboration_manager.broadcast_to_room(
        project_id,
        {
            "type": "presence_join",
            "client_instance_id": session.client_instance_id,
            "session_id": session.session_id,
            "user_name": session.user_name,
            "role": session.role,
        },
        exclude_client_instance_id=session.client_instance_id,
    )

    # 9. Inbound receiver loop
    try:
        while True:
            data = await websocket.receive_json()
            session.last_activity = time.monotonic()
            msg_type = data.get("type")

            if msg_type == "ping":
                session.send_pong(data.get("client_time"))

            elif msg_type == "cursor_move":
                session.cursor_position = data.get("position")
                collaboration_manager.broadcast_to_room(
                    project_id,
                    {
                        "type": "cursor_move",
                        "client_instance_id": session.client_instance_id,
                        "session_id": session.session_id,
                        "position": session.cursor_position,
                    },
                    exclude_client_instance_id=session.client_instance_id,
                )

            elif msg_type == "selection_change":
                session.selected_ids = data.get("selected_ids", [])
                collaboration_manager.broadcast_to_room(
                    project_id,
                    {
                        "type": "selection_change",
                        "client_instance_id": session.client_instance_id,
                        "session_id": session.session_id,
                        "selected_ids": session.selected_ids,
                    },
                    exclude_client_instance_id=session.client_instance_id,
                )
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("WebSocket client %s disconnected: %s", cid, exc)
    finally:
        await collaboration_manager.unregister_session(session)
