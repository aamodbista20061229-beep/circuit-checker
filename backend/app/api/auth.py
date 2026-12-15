"""Authentication and user account endpoints (register, login, logout, me)."""

from datetime import timedelta
import logging

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.auth import (
    ROLE_HIERARCHY,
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
    ProjectMember,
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
    target_session: SessionModel | None = None,
) -> list[ClaimedProjectSummary]:
    """
    Safely and transactionally transfer all projects from guest workspace to user workspace,
    and preserve valid external project/workspace collaborator memberships for the user.
    Resolves name collisions, links guest session to user, and marks guest session revoked.
    """
    # If target_session not provided, resolve user's most recent active session
    if target_session is None:
        target_session = (
            db.query(SessionModel)
            .filter(SessionModel.user_id == user.id, SessionModel.is_revoked == False)
            .order_by(SessionModel.created_at.desc())
            .first()
        )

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

    # Fetch all projects in those guest workspaces
    projects = (
        db.query(Project)
        .filter(Project.workspace_id.in_(guest_ws_ids))
        .all()
        if guest_ws_ids
        else []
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

    # --- GAP-17-02: Preserve guest collaborator memberships in external projects ---
    guest_project_memberships = (
        db.query(ProjectMember)
        .filter(ProjectMember.session_id == guest_session.id)
        .all()
    )
    for g_pm in guest_project_memberships:
        proj = db.query(Project).filter(Project.id == g_pm.project_id).one_or_none()
        if not proj:
            db.delete(g_pm)
            continue

        # If project belonged to the guest's own workspace or target workspace,
        # user already has owner rights via workspace ownership.
        if proj.workspace_id in guest_ws_ids or proj.workspace_id == target_workspace.id:
            db.delete(g_pm)
            continue

        # Project belongs to an external workspace: preserve membership for the user
        if target_session is not None:
            target_pm = (
                db.query(ProjectMember)
                .filter(
                    ProjectMember.project_id == g_pm.project_id,
                    ProjectMember.session_id == target_session.id,
                )
                .one_or_none()
            )
            # Never grant ownership or elevated privileges
            safe_role = g_pm.role if g_pm.role != "owner" else "editor"

            if target_pm is not None:
                curr_weight = ROLE_HIERARCHY.get(target_pm.role, 0)
                guest_weight = ROLE_HIERARCHY.get(safe_role, 0)
                if guest_weight > curr_weight:
                    target_pm.role = safe_role
                db.delete(g_pm)
            else:
                g_pm.session_id = target_session.id
                g_pm.role = safe_role

    # Also preserve any external workspace collaborator memberships
    guest_workspace_memberships = (
        db.query(WorkspaceMember)
        .filter(
            WorkspaceMember.session_id == guest_session.id,
            WorkspaceMember.workspace_id.notin_(guest_ws_ids),
            WorkspaceMember.workspace_id != target_workspace.id,
        )
        .all()
    )
    for g_wm in guest_workspace_memberships:
        if target_session is not None:
            target_wm = (
                db.query(WorkspaceMember)
                .filter(
                    WorkspaceMember.workspace_id == g_wm.workspace_id,
                    WorkspaceMember.session_id == target_session.id,
                )
                .one_or_none()
            )
            safe_role = g_wm.role if g_wm.role != "owner" else "editor"
            if target_wm is not None:
                curr_w = ROLE_HIERARCHY.get(target_wm.role, 0)
                guest_w = ROLE_HIERARCHY.get(safe_role, 0)
                if guest_w > curr_w:
                    target_wm.role = safe_role
                db.delete(g_wm)
            else:
                g_wm.session_id = target_session.id
                g_wm.role = safe_role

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
            claimed_list = _transfer_guest_projects_internal(
                guest_session, user, user_ws, db, target_session=session_obj
            )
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
