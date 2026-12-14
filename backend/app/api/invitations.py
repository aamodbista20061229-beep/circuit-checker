"""Invitation creation, preview, atomic acceptance, listing, and revocation endpoints."""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Response
from sqlalchemy import or_, update
from sqlalchemy.orm import Session

from app.core.auth import (
    ROLE_HIERARCHY,
    generate_secure_token,
    get_current_session,
    get_effective_project_role,
    get_effective_workspace_role,
    hash_token,
)
from app.core.exceptions import AppError
from app.db.models import (
    Invitation,
    Project,
    ProjectMember,
    SessionModel,
    Workspace,
    WorkspaceMember,
    _new_uuid,
    _utcnow,
)
from app.db.session import get_db
from app.schemas.api import (
    InvitationAcceptRequest,
    InvitationAcceptResponse,
    InvitationCreateRequest,
    InvitationCreateResponse,
    InvitationPreviewRequest,
    InvitationPreviewResponse,
    InvitationSummaryResponse,
)

invitations_router = APIRouter(tags=["invitations"])


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _to_summary_response(inv: Invitation) -> InvitationSummaryResponse:
    return InvitationSummaryResponse(
        id=inv.id,
        workspace_id=inv.workspace_id,
        target_project_id=inv.target_project_id,
        role=inv.role,
        expires_at=inv.expires_at,
        max_uses=inv.max_uses,
        use_count=inv.use_count,
        is_revoked=inv.is_revoked,
        created_at=inv.created_at,
    )


@invitations_router.post(
    "/projects/{project_id}/invitations",
    response_model=InvitationCreateResponse,
    status_code=201,
)
def create_project_invitation(
    project_id: str,
    payload: InvitationCreateRequest,
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> InvitationCreateResponse:
    """Create an invitation link scoped to a specific project. Requires Editor or Owner role."""
    eff_role, project = get_effective_project_role(current_session, project_id, db)
    if ROLE_HIERARCHY[eff_role] < ROLE_HIERARCHY["editor"]:
        raise AppError(
            status_code=403,
            code="INSUFFICIENT_PERMISSIONS",
            message="You must be an editor or owner to create project invitations.",
        )

    raw_token = generate_secure_token()
    token_hash = hash_token(raw_token)
    now = _utcnow()
    expiry_days = payload.expiry_days or 7
    expires_at = now + timedelta(days=expiry_days)

    inv = Invitation(
        id=_new_uuid(),
        token_hash=token_hash,
        workspace_id=project.workspace_id,
        target_project_id=project.id,
        created_by_session_id=current_session.id,
        role=payload.role,
        expires_at=expires_at,
        max_uses=payload.max_uses,
        use_count=0,
        is_revoked=False,
        created_at=now,
    )
    db.add(inv)
    db.commit()
    db.refresh(inv)

    return InvitationCreateResponse(
        invitation_id=inv.id,
        invitation_token=raw_token,
        workspace_id=inv.workspace_id,
        target_project_id=inv.target_project_id,
        role=inv.role,
        expires_at=inv.expires_at,
        max_uses=inv.max_uses,
        created_at=inv.created_at,
    )


@invitations_router.post(
    "/workspaces/{workspace_id}/invitations",
    response_model=InvitationCreateResponse,
    status_code=201,
)
def create_workspace_invitation(
    workspace_id: str,
    payload: InvitationCreateRequest,
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> InvitationCreateResponse:
    """Create a workspace-wide invitation link. Requires Owner role."""
    eff_role, workspace = get_effective_workspace_role(current_session, workspace_id, db)
    if eff_role != "owner":
        raise AppError(
            status_code=403,
            code="INSUFFICIENT_PERMISSIONS",
            message="Only workspace owners can create workspace-wide invitations.",
        )

    raw_token = generate_secure_token()
    token_hash = hash_token(raw_token)
    now = _utcnow()
    expiry_days = payload.expiry_days or 7
    expires_at = now + timedelta(days=expiry_days)

    inv = Invitation(
        id=_new_uuid(),
        token_hash=token_hash,
        workspace_id=workspace.id,
        target_project_id=None,
        created_by_session_id=current_session.id,
        role=payload.role,
        expires_at=expires_at,
        max_uses=payload.max_uses,
        use_count=0,
        is_revoked=False,
        created_at=now,
    )
    db.add(inv)
    db.commit()
    db.refresh(inv)

    return InvitationCreateResponse(
        invitation_id=inv.id,
        invitation_token=raw_token,
        workspace_id=inv.workspace_id,
        target_project_id=None,
        role=inv.role,
        expires_at=inv.expires_at,
        max_uses=inv.max_uses,
        created_at=inv.created_at,
    )


def _execute_preview(token: str, db: Session) -> InvitationPreviewResponse:
    """Core logic to inspect invitation metadata without accepting or disclosing secrets."""
    candidate_hash = hash_token(token)
    inv = db.query(Invitation).filter(Invitation.token_hash == candidate_hash).one_or_none()
    now = _utcnow()

    if inv is None:
        raise AppError(
            status_code=404,
            code="INVITATION_NOT_FOUND",
            message="Invitation link not found or invalid.",
        )
    if inv.is_revoked:
        raise AppError(
            status_code=410,
            code="INVITATION_REVOKED",
            message="This invitation link has been revoked.",
        )
    if _ensure_utc(inv.expires_at) <= now:
        raise AppError(
            status_code=410,
            code="INVITATION_EXPIRED",
            message="This invitation link has expired.",
        )
    if inv.max_uses is not None and inv.use_count >= inv.max_uses:
        raise AppError(
            status_code=410,
            code="INVITATION_EXHAUSTED",
            message="This invitation link has reached its maximum usage limit.",
        )

    ws = db.query(Workspace).filter(Workspace.id == inv.workspace_id).one_or_none()
    ws_name = ws.name if ws else "Workspace"

    proj_name = None
    if inv.target_project_id:
        proj = db.query(Project).filter(Project.id == inv.target_project_id).one_or_none()
        if proj:
            proj_name = proj.name

    inviter_name = None
    if inv.created_by_session_id:
        creator = db.query(SessionModel).filter(SessionModel.id == inv.created_by_session_id).one_or_none()
        if creator:
            inviter_name = creator.display_name

    return InvitationPreviewResponse(
        workspace_id=inv.workspace_id,
        workspace_name=ws_name,
        target_project_id=inv.target_project_id,
        project_name=proj_name,
        inviter_display_name=inviter_name,
        role=inv.role,
        expires_at=inv.expires_at,
    )


@invitations_router.post(
    "/invitations/preview",
    response_model=InvitationPreviewResponse,
)
def preview_invitation_post(
    payload: InvitationPreviewRequest,
    db: Session = Depends(get_db),
) -> InvitationPreviewResponse:
    """
    Publicly inspect invitation metadata with token in POST request body.
    Canonical endpoint for modern clients; prevents raw secret leakage in web server access logs.
    """
    return _execute_preview(payload.token, db)


@invitations_router.get(
    "/invitations/{token}/preview",
    response_model=InvitationPreviewResponse,
    deprecated=True,
)
def preview_invitation(
    token: str,
    db: Session = Depends(get_db),
) -> InvitationPreviewResponse:
    """
    Legacy GET preview endpoint. Deprecated for browser clients because URL path tokens leak into access logs.
    Retained for backward compatibility.
    """
    return _execute_preview(token, db)


@invitations_router.post(
    "/invitations/accept",
    response_model=InvitationAcceptResponse,
)
def accept_invitation(
    payload: InvitationAcceptRequest,
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> InvitationAcceptResponse:
    """
    Atomically accept an invitation link using POST body token.
    Prevents race conditions using a single conditional UPDATE.
    """
    token_hash = hash_token(payload.token)
    now = _utcnow()

    # Atomic conditional increment
    stmt = (
        update(Invitation)
        .where(
            Invitation.token_hash == token_hash,
            Invitation.is_revoked == False,
            Invitation.expires_at > now,
            or_(
                Invitation.max_uses.is_(None),
                Invitation.use_count < Invitation.max_uses,
            ),
        )
        .values(use_count=Invitation.use_count + 1)
        .execution_options(synchronize_session="fetch")
    )
    result = db.execute(stmt)

    if result.rowcount == 0:
        # Determine specific reason
        inv = db.query(Invitation).filter(Invitation.token_hash == token_hash).one_or_none()
        if inv is None:
            raise AppError(status_code=404, code="INVITATION_NOT_FOUND", message="Invitation not found.")
        if inv.is_revoked:
            raise AppError(status_code=410, code="INVITATION_REVOKED", message="This invitation has been revoked.")
        if _ensure_utc(inv.expires_at) <= now:
            raise AppError(status_code=410, code="INVITATION_EXPIRED", message="This invitation has expired.")
        if inv.max_uses is not None and inv.use_count >= inv.max_uses:
            raise AppError(status_code=410, code="INVITATION_EXHAUSTED", message="This invitation has reached its usage limit.")
        raise AppError(status_code=400, code="INVITATION_INVALID", message="Invitation cannot be accepted.")

    inv = db.query(Invitation).filter(Invitation.token_hash == token_hash).one()

    # Upsert membership idempotently
    if inv.target_project_id:
        pm = db.query(ProjectMember).filter_by(
            project_id=inv.target_project_id,
            session_id=current_session.id,
        ).one_or_none()
        if pm is None:
            db.add(ProjectMember(
                id=_new_uuid(),
                project_id=inv.target_project_id,
                session_id=current_session.id,
                role=inv.role,
                created_at=now,
            ))
        elif ROLE_HIERARCHY.get(inv.role, 0) > ROLE_HIERARCHY.get(pm.role, 0):
            pm.role = inv.role
    else:
        wm = db.query(WorkspaceMember).filter_by(
            workspace_id=inv.workspace_id,
            session_id=current_session.id,
        ).one_or_none()
        if wm is None:
            db.add(WorkspaceMember(
                id=_new_uuid(),
                workspace_id=inv.workspace_id,
                session_id=current_session.id,
                role=inv.role,
                created_at=now,
            ))
        elif ROLE_HIERARCHY.get(inv.role, 0) > ROLE_HIERARCHY.get(wm.role, 0):
            wm.role = inv.role

    db.commit()

    return InvitationAcceptResponse(
        workspace_id=inv.workspace_id,
        target_project_id=inv.target_project_id,
        role=inv.role,
        accepted_at=now,
    )


@invitations_router.get(
    "/projects/{project_id}/invitations",
    response_model=list[InvitationSummaryResponse],
)
def list_project_invitations(
    project_id: str,
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> list[InvitationSummaryResponse]:
    """List active and historical invitations for a project. Requires Editor or Owner."""
    eff_role, project = get_effective_project_role(current_session, project_id, db)
    if ROLE_HIERARCHY[eff_role] < ROLE_HIERARCHY["editor"]:
        raise AppError(status_code=403, code="INSUFFICIENT_PERMISSIONS", message="Forbidden.")

    invs = (
        db.query(Invitation)
        .filter(Invitation.target_project_id == project.id)
        .order_by(Invitation.created_at.desc())
        .all()
    )
    return [_to_summary_response(inv) for inv in invs]


@invitations_router.delete("/invitations/{invitation_id}", status_code=204)
def revoke_invitation(
    invitation_id: str,
    current_session: SessionModel = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> Response:
    """Revoke an active invitation. Must be the creator or workspace owner."""
    inv = db.query(Invitation).filter(Invitation.id == invitation_id).one_or_none()
    if inv is None:
        raise AppError(status_code=404, code="INVITATION_NOT_FOUND", message="Invitation not found.")

    eff_role, _ = get_effective_workspace_role(current_session, inv.workspace_id, db)
    if inv.created_by_session_id != current_session.id and eff_role != "owner":
        raise AppError(status_code=403, code="INSUFFICIENT_PERMISSIONS", message="Cannot revoke this invitation.")

    inv.is_revoked = True
    db.commit()
    return Response(status_code=204)
