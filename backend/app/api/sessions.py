"""Guest sessions API endpoints with token hashing, rotation, and revocation."""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.core.auth import (
    SESSION_INITIAL_DAYS,
    generate_secure_token,
    get_current_session,
    hash_token,
    sanitize_display_name,
)
from app.core.exceptions import AppError
from app.db.models import SessionModel, Workspace, WorkspaceMember, _new_uuid, _utcnow
from app.db.session import get_db
from app.schemas.api import (
    GuestSessionCreateRequest,
    GuestSessionResponse,
    SessionResponse,
    SessionRotateResponse,
    SessionUpdateRequest,
)

sessions_router = APIRouter(prefix="/sessions", tags=["sessions"])


def _to_session_response(s: SessionModel) -> SessionResponse:
    return SessionResponse(
        session_id=s.id,
        display_name=s.display_name,
        is_legacy=s.is_legacy,
        created_at=s.created_at,
        last_seen_at=s.last_seen_at,
        expires_at=s.expires_at,
    )


@sessions_router.post("/guest", response_model=GuestSessionResponse, status_code=201)
def create_guest_session(
    payload: GuestSessionCreateRequest | None = None,
    db: Session = Depends(get_db),
) -> GuestSessionResponse:
    """Create a new unauthenticated guest session and a default private workspace."""
    display_name = "Guest"
    if payload and payload.display_name:
        display_name = sanitize_display_name(payload.display_name)

    raw_token = generate_secure_token()
    token_hash = hash_token(raw_token)
    now = _utcnow()
    expires_at = now + timedelta(days=SESSION_INITIAL_DAYS)

    session_obj = SessionModel(
        id=_new_uuid(),
        token_hash=token_hash,
        display_name=display_name,
        is_legacy=False,
        is_revoked=False,
        created_at=now,
        last_seen_at=now,
        expires_at=expires_at,
    )
    db.add(session_obj)
    db.flush()

    # Create default private workspace for this guest
    ws = Workspace(
        id=_new_uuid(),
        name=f"{display_name}'s Workspace",
        owner_type="guest",
        owner_id=session_obj.id,
        token_hash=hash_token(generate_secure_token()),
        created_at=now,
    )
    db.add(ws)
    db.flush()

    # Grant session owner role in workspace
    wm = WorkspaceMember(
        id=_new_uuid(),
        workspace_id=ws.id,
        session_id=session_obj.id,
        role="owner",
        created_at=now,
    )
    db.add(wm)
    db.commit()
    db.refresh(session_obj)

    return GuestSessionResponse(
        session_token=raw_token,
        session=_to_session_response(session_obj),
        default_workspace_id=ws.id,
    )


@sessions_router.get("/me", response_model=SessionResponse)
def get_my_session(
    current_session: SessionModel = Depends(get_current_session),
) -> SessionResponse:
    """Return active session identity and metadata."""
    return _to_session_response(current_session)


@sessions_router.patch("/me", response_model=SessionResponse)
def update_my_session(
    payload: SessionUpdateRequest,
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> SessionResponse:
    """Update active session display name with strict validation."""
    clean_name = sanitize_display_name(payload.display_name)
    current_session.display_name = clean_name
    db.commit()
    db.refresh(current_session)
    return _to_session_response(current_session)


@sessions_router.delete("/me", status_code=204)
def revoke_my_session(
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> Response:
    """Explicitly revoke active session."""
    current_session.is_revoked = True
    current_session.expires_at = _utcnow()
    db.commit()
    return Response(status_code=204)


@sessions_router.post("/rotate", response_model=SessionRotateResponse)
def rotate_my_session(
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> SessionRotateResponse:
    """
    Atomically rotate the active session secret token.
    Invalidates the old token hash and issues a fresh bearer token.
    """
    new_raw_token = generate_secure_token()
    new_hash = hash_token(new_raw_token)
    now = _utcnow()

    current_session.token_hash = new_hash
    current_session.last_seen_at = now
    db.commit()
    db.refresh(current_session)

    return SessionRotateResponse(
        session_token=new_raw_token,
        session=_to_session_response(current_session),
    )
