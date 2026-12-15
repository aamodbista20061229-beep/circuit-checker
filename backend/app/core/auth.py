"""Authentication, session lifecycle, and deterministic RBAC resolution for Task 15."""

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import re
import secrets
from typing import Literal

from fastapi import Depends, Header
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.db.models import (
    Project,
    ProjectMember,
    SessionModel,
    User,
    Workspace,
    WorkspaceMember,
    _new_uuid,
    _utcnow,
)
from app.db.session import get_db

# Role numeric hierarchy: owner (3) > editor (2) > viewer (1) > none (0)
ROLE_HIERARCHY: dict[str, int] = {
    "owner": 3,
    "editor": 2,
    "viewer": 1,
    "none": 0,
}

RoleName = Literal["owner", "editor", "viewer", "none"]

# Display name validation pattern: alphanumeric, spaces, hyphens, 1-50 chars
DISPLAY_NAME_REGEX = re.compile(r"^[a-zA-Z0-9 _-]{1,50}$")
EMAIL_REGEX = re.compile(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$")

# Session lifecycle constants
SESSION_INITIAL_DAYS = 30
SESSION_SLIDING_TRIGGER_DAYS = 7
SESSION_SLIDING_EXTEND_DAYS = 14
SESSION_MAX_CEILING_DAYS = 90
LEGACY_SESSION_DAYS = 3650  # 10 years for capability token backward compatibility
PBKDF2_ITERATIONS = 600_000


def hash_token(raw_token: str) -> str:
    """Return SHA-256 hex digest of a bearer or capability token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def hash_password(raw_password: str) -> str:
    """Hash password using PBKDF2-HMAC-SHA256 with 600,000 iterations and 16-byte salt."""
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac("sha256", raw_password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${derived.hex()}"


def verify_password(raw_password: str, stored_hash: str) -> bool:
    """Verify raw password against stored PBKDF2 hash using constant-time comparison."""
    try:
        parts = stored_hash.split("$")
        if len(parts) != 4 or parts[0] != "pbkdf2_sha256":
            return False
        iterations = int(parts[1])
        salt = bytes.fromhex(parts[2])
        target_hash = parts[3]
        derived = hashlib.pbkdf2_hmac("sha256", raw_password.encode("utf-8"), salt, iterations)
        return hmac.compare_digest(derived.hex(), target_hash)
    except Exception:
        return False


def normalize_email(email: str) -> str:
    """Validate and normalize email to lowercase. Raise AppError if invalid."""
    if not isinstance(email, str):
        raise AppError(
            status_code=400,
            code="INVALID_EMAIL",
            message="A valid email address is required.",
        )
    cleaned = email.strip().lower()
    if not cleaned or len(cleaned) > 255 or not EMAIL_REGEX.match(cleaned):
        raise AppError(
            status_code=400,
            code="INVALID_EMAIL",
            message="A valid email address is required.",
        )
    return cleaned


def validate_password(password: str) -> str:
    """Validate password strength (min 8 chars, max 256 chars)."""
    if not isinstance(password, str) or len(password) < 8:
        raise AppError(
            status_code=400,
            code="INVALID_PASSWORD",
            message="Password must be at least 8 characters long.",
        )
    if len(password) > 256:
        raise AppError(
            status_code=400,
            code="INVALID_PASSWORD",
            message="Password cannot exceed 256 characters.",
        )
    return password


def generate_secure_token() -> str:
    """Generate 256 bits of URL-safe entropy (~43 chars)."""
    return secrets.token_urlsafe(32)


def sanitize_display_name(raw_name: str) -> str:
    """Validate and clean guest display name. Raise AppError if invalid."""
    cleaned = raw_name.strip()
    if not cleaned or not DISPLAY_NAME_REGEX.match(cleaned):
        raise AppError(
            status_code=400,
            code="INVALID_DISPLAY_NAME",
            message="Display name must be between 1 and 50 characters and contain only letters, numbers, spaces, underscores, or hyphens.",
        )
    return cleaned


def calculate_sliding_expiration(created_at: datetime, current_expires_at: datetime, now: datetime | None = None) -> datetime:
    """Calculate sliding expiration enforcing the 90-day ceiling from created_at."""
    if now is None:
        now = _utcnow()
    
    # Ensure timezone awareness
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    if current_expires_at.tzinfo is None:
        current_expires_at = current_expires_at.replace(tzinfo=timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    remaining_ttl = current_expires_at - now
    if remaining_ttl <= timedelta(days=SESSION_SLIDING_TRIGGER_DAYS):
        candidate_expires = now + timedelta(days=SESSION_SLIDING_EXTEND_DAYS)
        hard_ceiling = created_at + timedelta(days=SESSION_MAX_CEILING_DAYS)
        return min(candidate_expires, hard_ceiling)
    return current_expires_at


def get_current_session(
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_session_token: str | None = Header(default=None, alias="X-Session-Token"),
    x_workspace_token: str | None = Header(default=None, alias="X-Workspace-Token"),
    db: Session = Depends(get_db),
) -> SessionModel:
    """
    Authenticate caller via Authorization Bearer token, X-Session-Token, or legacy X-Workspace-Token.
    Enforces revocation, expiration, updates last_seen_at and sliding expiration.
    """
    raw_token: str | None = None
    if isinstance(authorization, str) and authorization.startswith("Bearer "):
        raw_token = authorization[7:].strip()
    elif isinstance(x_session_token, str) and x_session_token.strip():
        raw_token = x_session_token.strip()
    elif isinstance(x_workspace_token, str) and x_workspace_token.strip():
        raw_token = x_workspace_token.strip()

    if not raw_token:
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="Missing Authorization Bearer token, X-Session-Token, or X-Workspace-Token header.",
        )

    candidate_hash = hash_token(raw_token)
    session_obj = (
        db.query(SessionModel)
        .filter(SessionModel.token_hash == candidate_hash)
        .one_or_none()
    )

    now = _utcnow()

    # If not found in sessions, check if it's a legacy capability workspace token
    if session_obj is None:
        legacy_workspace = (
            db.query(Workspace)
            .filter(
                Workspace.token_hash == candidate_hash,
                Workspace.owner_type == "capability",
            )
            .one_or_none()
        )
        if legacy_workspace is not None and hmac.compare_digest(legacy_workspace.token_hash, candidate_hash):
            # Synthesize/persist a legacy session and link as owner
            session_obj = SessionModel(
                id=_new_uuid(),
                token_hash=candidate_hash,
                display_name="Legacy Workspace Owner",
                is_legacy=True,
                created_at=legacy_workspace.created_at,
                last_seen_at=now,
                expires_at=now + timedelta(days=LEGACY_SESSION_DAYS),
            )
            db.add(session_obj)
            db.flush()

            # Ensure workspace membership exists
            existing_wm = (
                db.query(WorkspaceMember)
                .filter_by(workspace_id=legacy_workspace.id, session_id=session_obj.id)
                .one_or_none()
            )
            if not existing_wm:
                db.add(
                    WorkspaceMember(
                        id=_new_uuid(),
                        workspace_id=legacy_workspace.id,
                        session_id=session_obj.id,
                        role="owner",
                        created_at=now,
                    )
                )
            db.commit()
            db.refresh(session_obj)
        else:
            raise AppError(
                status_code=401,
                code="INVALID_CREDENTIALS",
                message="Invalid or unrecognized session token.",
            )

    # Validate revocation
    if session_obj.is_revoked:
        raise AppError(
            status_code=401,
            code="SESSION_REVOKED",
            message="Session has been revoked. Please re-authenticate.",
        )

    # Validate session expiration
    expires_at = session_obj.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if expires_at <= now:
        raise AppError(
            status_code=401,
            code="SESSION_EXPIRED",
            message="Session has expired. Please re-authenticate.",
        )

    # Sliding extension for non-legacy sessions
    if not session_obj.is_legacy:
        new_expires_at = calculate_sliding_expiration(
            session_obj.created_at, session_obj.expires_at, now
        )
        session_obj.expires_at = new_expires_at

    session_obj.last_seen_at = now
    db.commit()
    db.refresh(session_obj)
    return session_obj


def get_effective_project_role(
    session: SessionModel,
    project_id: str,
    db: Session,
) -> tuple[RoleName, Project]:
    """
    Resolve effective role on project using R_eff = max(R_W, R_P).
    Returns (effective_role, project). If user has no access (role == 0), raises 404
    to prevent leaking project existence.
    """
    project = db.query(Project).filter(Project.id == project_id).one_or_none()
    if project is None:
        raise AppError(
            status_code=404,
            code="PROJECT_NOT_FOUND",
            message=f"Project '{project_id}' was not found.",
        )

    # 1. Check workspace membership
    wm = (
        db.query(WorkspaceMember)
        .filter_by(workspace_id=project.workspace_id, session_id=session.id)
        .one_or_none()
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
                .filter(
                    WorkspaceMember.workspace_id == project.workspace_id,
                    WorkspaceMember.session_id.in_(user_session_ids),
                )
                .order_by(WorkspaceMember.created_at.desc())
                .first()
            )
    workspace_role: RoleName = wm.role if wm else "none"

    # Direct workspace ownership fallback if no explicit WorkspaceMember row
    if workspace_role == "none":
        ws = db.query(Workspace).filter(Workspace.id == project.workspace_id).one_or_none()
        if ws is not None:
            if ws.owner_type == "guest" and ws.owner_id == session.id:
                workspace_role = "owner"
            elif session.user_id and ws.owner_type == "user" and ws.owner_id == session.user_id:
                workspace_role = "owner"

    # 2. Check project membership
    pm = (
        db.query(ProjectMember)
        .filter_by(project_id=project.id, session_id=session.id)
        .one_or_none()
    )
    if pm is None and session.user_id:
        user_session_ids = [
            s[0]
            for s in db.query(SessionModel.id)
            .filter(SessionModel.user_id == session.user_id)
            .all()
        ]
        if user_session_ids:
            pm = (
                db.query(ProjectMember)
                .filter(
                    ProjectMember.project_id == project.id,
                    ProjectMember.session_id.in_(user_session_ids),
                )
                .order_by(ProjectMember.created_at.desc())
                .first()
            )
    project_member_role: RoleName = pm.role if pm else "none"

    # 3. Resolve max role
    w_weight = ROLE_HIERARCHY.get(workspace_role, 0)
    p_weight = ROLE_HIERARCHY.get(project_member_role, 0)

    if w_weight >= p_weight:
        eff_role = workspace_role
    else:
        eff_role = project_member_role

    if eff_role == "none" or eff_role not in ROLE_HIERARCHY or ROLE_HIERARCHY[eff_role] == 0:
        raise AppError(
            status_code=404,
            code="PROJECT_NOT_FOUND",
            message=f"Project '{project_id}' was not found.",
        )

    return eff_role, project


def get_effective_workspace_role(
    session: SessionModel,
    workspace_id: str,
    db: Session,
) -> tuple[RoleName, Workspace]:
    """
    Resolve effective role on a workspace.
    Returns (effective_role, workspace). If user has no access, raises 404.
    """
    workspace = db.query(Workspace).filter(Workspace.id == workspace_id).one_or_none()
    if workspace is None:
        raise AppError(
            status_code=404,
            code="WORKSPACE_NOT_FOUND",
            message=f"Workspace '{workspace_id}' was not found.",
        )

    # 1. Direct workspace ownership takes precedence
    if workspace.owner_type == "guest" and workspace.owner_id == session.id:
        return "owner", workspace
    if session.user_id and workspace.owner_type == "user" and workspace.owner_id == session.user_id:
        return "owner", workspace

    # 2. Check workspace membership for active session
    wm = (
        db.query(WorkspaceMember)
        .filter_by(workspace_id=workspace.id, session_id=session.id)
        .one_or_none()
    )

    # 3. Check workspace membership across all sessions of the authenticated user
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
                .filter(
                    WorkspaceMember.workspace_id == workspace.id,
                    WorkspaceMember.session_id.in_(user_session_ids),
                )
                .order_by(WorkspaceMember.created_at.desc())
                .first()
            )

    if wm is None or wm.role not in ROLE_HIERARCHY or ROLE_HIERARCHY[wm.role] == 0:
        raise AppError(
            status_code=404,
            code="WORKSPACE_NOT_FOUND",
            message=f"Workspace '{workspace_id}' was not found.",
        )

    return wm.role, workspace


def get_current_user(
    session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> tuple[User, SessionModel]:
    """
    Ensure the active session belongs to a registered user account.
    Returns (user, session).
    """
    if not session.user_id:
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="This action requires logging into a registered user account.",
        )
    user = db.query(User).filter(User.id == session.user_id).one_or_none()
    if user is None:
        raise AppError(
            status_code=401,
            code="USER_NOT_FOUND",
            message="Associated user account was not found.",
        )
    return user, session
