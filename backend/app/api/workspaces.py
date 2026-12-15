"""Workspace creation and X-Workspace-Token capability authorization."""

import hashlib
import hmac
import secrets

from fastapi import APIRouter, Depends, Header
from sqlalchemy.orm import Session

from app.core.auth import get_current_session
from app.core.exceptions import AppError
from app.db.models import SessionModel, Workspace, WorkspaceMember
from app.db.session import get_db
from app.schemas.api import WorkspaceCreateRequest, WorkspaceCreateResponse

workspaces_router = APIRouter(prefix="/workspaces", tags=["workspaces"])


def hash_workspace_token(raw_token: str) -> str:
    """Return SHA-256 hex digest of a workspace capability token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def require_workspace(
    x_workspace_token: str | None = Header(default=None, alias="X-Workspace-Token"),
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    db: Session = Depends(get_db),
) -> Workspace:
    """
    Authenticate caller via X-Workspace-Token or modern Session token.
    Preserves exact backward compatibility for existing tests and clients.
    """
    # 1. Exact backward compatibility for legacy X-Workspace-Token header
    if isinstance(x_workspace_token, str):
        candidate_hash = hash_workspace_token(x_workspace_token)
        workspace = (
            db.query(Workspace)
            .filter(Workspace.token_hash == candidate_hash)
            .one_or_none()
        )
        if workspace is None or not hmac.compare_digest(workspace.token_hash, candidate_hash):
            raise AppError(
                status_code=403,
                code="INVALID_WORKSPACE_TOKEN",
                message="Invalid workspace capability token.",
            )
        return workspace

    # 2. Modern Session-based authentication
    auth_val = authorization if isinstance(authorization, str) else None
    sess_val = x_session_token if isinstance(x_session_token, str) else None

    if not auth_val and not sess_val:
        raise AppError(
            status_code=401,
            code="WORKSPACE_TOKEN_REQUIRED",
            message="Missing X-Workspace-Token or session authorization header.",
        )

    session = get_current_session(
        authorization=auth_val,
        x_session_token=sess_val,
        x_workspace_token=None,
        db=db,
    )
    wm = (
        db.query(WorkspaceMember)
        .filter_by(session_id=session.id)
        .order_by(WorkspaceMember.created_at.asc())
        .first()
    )
    if wm is None and session.user_id:
        user_session_ids = [
            s[0]
            for s in db.query(SessionModel.id)
            .filter(SessionModel.user_id == session.user_id)
            .all()
        ]
        if user_session_ids:
            wm = (
                db.query(WorkspaceMember)
                .filter(WorkspaceMember.session_id.in_(user_session_ids))
                .order_by(WorkspaceMember.created_at.asc())
                .first()
            )

    if wm is not None:
        workspace = db.query(Workspace).filter_by(id=wm.workspace_id).one_or_none()
        if workspace is not None:
            return workspace

    workspace = db.query(Workspace).filter_by(owner_id=session.id).first()
    if workspace is None and session.user_id:
        workspace = (
            db.query(Workspace)
            .filter(Workspace.owner_type == "user", Workspace.owner_id == session.user_id)
            .first()
        )
    if workspace is None:
        workspace = db.query(Workspace).filter_by(token_hash=session.token_hash).first()

    if workspace is None:
        raise AppError(status_code=404, code="WORKSPACE_NOT_FOUND", message="No active workspace found for this session.")

    return workspace


@workspaces_router.post(
    "",
    response_model=WorkspaceCreateResponse,
    status_code=201,
)
def create_workspace(
    payload: WorkspaceCreateRequest,
    db: Session = Depends(get_db),
) -> WorkspaceCreateResponse:
    """Create a workspace and return its capability token exactly once."""
    raw_token = secrets.token_urlsafe(32)
    ws = Workspace(
        name=payload.name,
        owner_type="capability",
        token_hash=hash_workspace_token(raw_token),
    )
    db.add(ws)
    db.commit()
    db.refresh(ws)
    return WorkspaceCreateResponse(
        workspace_id=ws.id,
        name=ws.name,
        owner_type=ws.owner_type,
        workspace_token=raw_token,
        created_at=ws.created_at,
    )
