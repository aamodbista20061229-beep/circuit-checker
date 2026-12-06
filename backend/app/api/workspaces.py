"""Workspace creation and X-Workspace-Token capability authorization."""

import hashlib
import hmac
import secrets

from fastapi import APIRouter, Depends, Header
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.db.models import Workspace
from app.db.session import get_db
from app.schemas.api import WorkspaceCreateRequest, WorkspaceCreateResponse

workspaces_router = APIRouter(prefix="/workspaces", tags=["workspaces"])


def hash_workspace_token(raw_token: str) -> str:
    """Return SHA-256 hex digest of a workspace capability token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def require_workspace(
    x_workspace_token: str | None = Header(default=None, alias="X-Workspace-Token"),
    db: Session = Depends(get_db),
) -> Workspace:
    """Authenticate caller via X-Workspace-Token using constant-time hash comparison."""
    if not x_workspace_token:
        raise AppError(
            status_code=401,
            code="WORKSPACE_TOKEN_REQUIRED",
            message="Missing X-Workspace-Token header.",
        )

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
