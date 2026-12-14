"""Authentication and user account endpoints (register, login, logout, me)."""

from datetime import timedelta
import logging

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.auth import (
    SESSION_INITIAL_DAYS,
    generate_secure_token,
    get_current_session,
    hash_password,
    hash_token,
    normalize_email,
    sanitize_display_name,
    validate_password,
    verify_password,
)
from app.core.exceptions import AppError
from app.db.models import (
    Project,
    SessionModel,
    User,
    Workspace,
    WorkspaceMember,
    _new_uuid,
    _utcnow,
)
from app.db.session import get_db
from app.schemas.api import (
    AuthTokenResponse,
    ClaimedProjectSummary,
    UserLoginRequest,
    UserRegisterRequest,
    UserResponse,
)

logger = logging.getLogger("circuit_checker.auth")

auth_router = APIRouter(prefix="/auth", tags=["auth"])


def _transfer_guest_projects_internal(
    guest_session: SessionModel,
    user: User,
    target_workspace: Workspace,
    db: Session,
) -> list[ClaimedProjectSummary]:
    """
    Safely and transactionally transfer all projects from guest workspace to user workspace.
    Resolves name collisions, links guest session to user, and marks guest session revoked.
    """
    # Find all guest workspaces owned by this guest session
    guest_workspaces = (
        db.query(Workspace)
        .filter(Workspace.owner_type == "guest", Workspace.owner_id == guest_session.id)
        .all()
    )
    guest_ws_ids = [gw.id for gw in guest_workspaces]

    # Also check workspaces where guest was owner via WorkspaceMember
    owner_memberships = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.session_id == guest_session.id, WorkspaceMember.role == "owner")
        .all()
    )
    for om in owner_memberships:
        if om.workspace_id not in guest_ws_ids:
            # Check if this workspace is a guest workspace
            ws = db.query(Workspace).filter(Workspace.id == om.workspace_id).one_or_none()
            if ws and ws.owner_type == "guest":
                guest_ws_ids.append(ws.id)

    if not guest_ws_ids:
        # Mark guest session claimed/retired even if 0 projects
        guest_session.user_id = user.id
        guest_session.is_revoked = True
        return []

    # Fetch all projects in those guest workspaces
    projects = (
        db.query(Project)
        .filter(Project.workspace_id.in_(guest_ws_ids))
        .all()
    )

    # Existing project names in user's target workspace
    existing_names = {
        p.name
        for p in db.query(Project.name).filter(Project.workspace_id == target_workspace.id).all()
    }

    claimed: list[ClaimedProjectSummary] = []
    for project in projects:
        original_name = project.name
        new_name = original_name

        # Resolve name collision
        if new_name in existing_names:
            suffix_idx = 1
            candidate = f"{original_name} (Claimed)"
            while candidate in existing_names:
                suffix_idx += 1
                candidate = f"{original_name} (Claimed {suffix_idx})"
            new_name = candidate

        existing_names.add(new_name)
        project.name = new_name
        project.workspace_id = target_workspace.id

        claimed.append(
            ClaimedProjectSummary(
                id=project.id,
                name=project.name,
                original_name=original_name,
                revision=project.current_revision,
            )
        )

    # Associate guest session with user and retire it
    guest_session.user_id = user.id
    guest_session.is_revoked = True

    return claimed


@auth_router.post("/register", response_model=AuthTokenResponse, status_code=201)
def register_user(
    payload: UserRegisterRequest,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    """Register a new user account, initialize personal workspace, and issue session."""
    email = normalize_email(payload.email)
    validate_password(payload.password)
    display_name = sanitize_display_name(payload.display_name)

    # Check for existing email
    existing = db.query(User).filter(User.email == email).one_or_none()
    if existing is not None:
        raise AppError(
            status_code=409,
            code="EMAIL_ALREADY_REGISTERED",
            message="An account with this email address already exists.",
        )

    now = _utcnow()
    user_id = _new_uuid()

    # Create user
    user = User(
        id=user_id,
        email=email,
        password_hash=hash_password(payload.password),
        display_name=display_name,
        created_at=now,
        updated_at=now,
    )
    db.add(user)
    db.flush()

    # Create primary user workspace
    user_ws = Workspace(
        id=_new_uuid(),
        name=f"{display_name}'s Workspace",
        owner_type="user",
        owner_id=user.id,
        token_hash=hash_token(generate_secure_token()),
        created_at=now,
    )
    db.add(user_ws)
    db.flush()

    # Create active session for the new user
    raw_session_token = generate_secure_token()
    session_obj = SessionModel(
        id=_new_uuid(),
        user_id=user.id,
        token_hash=hash_token(raw_session_token),
        display_name=display_name,
        is_legacy=False,
        is_revoked=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=SESSION_INITIAL_DAYS),
    )
    db.add(session_obj)
    db.flush()

    # Grant session owner role in user workspace
    wm = WorkspaceMember(
        id=_new_uuid(),
        workspace_id=user_ws.id,
        session_id=session_obj.id,
        role="owner",
        created_at=now,
    )
    db.add(wm)

    # Optional immediate guest claiming
    claimable_count = 0
    if payload.guest_session_token and payload.guest_session_token.strip():
        guest_token_hash = hash_token(payload.guest_session_token.strip())
        guest_session = (
            db.query(SessionModel)
            .filter(SessionModel.token_hash == guest_token_hash)
            .one_or_none()
        )
        if (
            guest_session is not None
            and not guest_session.is_revoked
            and (guest_session.user_id is None or guest_session.user_id == user.id)
        ):
            claimed_list = _transfer_guest_projects_internal(guest_session, user, user_ws, db)
            claimable_count = len(claimed_list)

    db.commit()
    db.refresh(user)
    db.refresh(session_obj)

    return AuthTokenResponse(
        session_id=session_obj.id,
        token=raw_session_token,
        display_name=user.display_name,
        expires_at=session_obj.expires_at,
        user=UserResponse(
            id=user.id,
            email=user.email,
            display_name=user.display_name,
            created_at=user.created_at,
        ),
        claimable_projects_count=claimable_count,
    )


@auth_router.post("/login", response_model=AuthTokenResponse)
def login_user(
    payload: UserLoginRequest,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    """Authenticate user with email and password, creating an active authenticated session."""
    email = normalize_email(payload.email)

    user = db.query(User).filter(User.email == email).one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppError(
            status_code=401,
            code="INVALID_CREDENTIALS",
            message="Invalid email or password.",
        )

    now = _utcnow()

    # Find or ensure user's workspace
    user_ws = (
        db.query(Workspace)
        .filter(Workspace.owner_type == "user", Workspace.owner_id == user.id)
        .first()
    )
    if user_ws is None:
        user_ws = Workspace(
            id=_new_uuid(),
            name=f"{user.display_name}'s Workspace",
            owner_type="user",
            owner_id=user.id,
            token_hash=hash_token(generate_secure_token()),
            created_at=now,
        )
        db.add(user_ws)
        db.flush()

    # Create new authenticated session
    raw_session_token = generate_secure_token()
    session_obj = SessionModel(
        id=_new_uuid(),
        user_id=user.id,
        token_hash=hash_token(raw_session_token),
        display_name=user.display_name,
        is_legacy=False,
        is_revoked=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=SESSION_INITIAL_DAYS),
    )
    db.add(session_obj)
    db.flush()

    # Link session to all user-owned workspaces
    user_workspaces = (
        db.query(Workspace)
        .filter(Workspace.owner_type == "user", Workspace.owner_id == user.id)
        .all()
    )
    for ws in user_workspaces:
        db.add(
            WorkspaceMember(
                id=_new_uuid(),
                workspace_id=ws.id,
                session_id=session_obj.id,
                role="owner",
                created_at=now,
            )
        )

    # Check for claimable projects in guest session
    claimable_count = 0
    if payload.guest_session_token and payload.guest_session_token.strip():
        guest_token_hash = hash_token(payload.guest_session_token.strip())
        guest_session = (
            db.query(SessionModel)
            .filter(SessionModel.token_hash == guest_token_hash)
            .one_or_none()
        )
        if (
            guest_session is not None
            and not guest_session.is_revoked
            and (guest_session.user_id is None or guest_session.user_id == user.id)
        ):
            # Count projects in guest's workspace
            guest_workspaces = (
                db.query(Workspace)
                .filter(Workspace.owner_type == "guest", Workspace.owner_id == guest_session.id)
                .all()
            )
            g_ws_ids = [gw.id for gw in guest_workspaces]
            claimable_count = (
                db.query(Project).filter(Project.workspace_id.in_(g_ws_ids)).count()
                if g_ws_ids
                else 0
            )

    db.commit()
    db.refresh(session_obj)

    return AuthTokenResponse(
        session_id=session_obj.id,
        token=raw_session_token,
        display_name=user.display_name,
        expires_at=session_obj.expires_at,
        user=UserResponse(
            id=user.id,
            email=user.email,
            display_name=user.display_name,
            created_at=user.created_at,
        ),
        claimable_projects_count=claimable_count,
    )


@auth_router.post("/logout", status_code=200)
def logout_user(
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Revoke active session upon logout."""
    current_session.is_revoked = True
    db.commit()
    return {"message": "Logged out successfully"}


@auth_router.get("/me", response_model=AuthTokenResponse)
def get_auth_me(
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    """Return active user account and session details."""
    if not current_session.user_id:
        raise AppError(
            status_code=401,
            code="AUTHENTICATION_REQUIRED",
            message="Active session is not authenticated with a user account.",
        )

    user = db.query(User).filter(User.id == current_session.user_id).one_or_none()
    if user is None:
        raise AppError(
            status_code=401,
            code="USER_NOT_FOUND",
            message="Associated user account was not found.",
        )

    return AuthTokenResponse(
        session_id=current_session.id,
        token="",  # Do not re-issue raw token on /me
        display_name=user.display_name,
        expires_at=current_session.expires_at,
        user=UserResponse(
            id=user.id,
            email=user.email,
            display_name=user.display_name,
            created_at=user.created_at,
        ),
        claimable_projects_count=0,
    )
