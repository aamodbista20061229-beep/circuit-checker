"""Tests for Phase 1: Sessions, RBAC matrix, and backward-compatible authentication."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import pytest
from sqlalchemy.orm import Session, sessionmaker

from app.core.auth import (
    calculate_sliding_expiration,
    generate_secure_token,
    get_current_session,
    get_effective_project_role,
    get_effective_workspace_role,
    hash_token,
    sanitize_display_name,
)
from app.core.exceptions import AppError
from app.db.models import (
    Base,
    Project,
    ProjectMember,
    SessionModel,
    Workspace,
    WorkspaceMember,
    _new_uuid,
    _utcnow,
)
from app.db.session import create_db_engine


@pytest.fixture()
def db_session(tmp_path: Path):
    db_file = tmp_path / "test_auth.db"
    engine = create_db_engine(f"sqlite:///{db_file}")
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = TestingSession()
    try:
        yield session
    finally:
        session.close()


def test_hash_token_consistency():
    tok = "my-secret-test-token"
    h1 = hash_token(tok)
    h2 = hash_token(tok)
    assert h1 == h2
    assert len(h1) == 64


def test_generate_secure_token():
    tok1 = generate_secure_token()
    tok2 = generate_secure_token()
    assert tok1 != tok2
    assert len(tok1) >= 40


def test_sanitize_display_name_valid():
    assert sanitize_display_name("Alice") == "Alice"
    assert sanitize_display_name(" Bob 123_test ") == "Bob 123_test"
    assert sanitize_display_name("User-Name_99") == "User-Name_99"


def test_sanitize_display_name_invalid():
    with pytest.raises(AppError) as exc_info:
        sanitize_display_name("<script>alert(1)</script>")
    assert exc_info.value.code == "INVALID_DISPLAY_NAME"

    with pytest.raises(AppError):
        sanitize_display_name("   ")

    with pytest.raises(AppError):
        sanitize_display_name("a" * 51)


def test_calculate_sliding_expiration():
    now = datetime(2026, 1, 1, 12, 0, 0, tzinfo=timezone.utc)
    created_at = now

    # 1. More than 7 days left -> no change
    expires_at = now + timedelta(days=20)
    res = calculate_sliding_expiration(created_at, expires_at, now)
    assert res == expires_at

    # 2. 5 days left -> extends by 14 days
    expires_at = now + timedelta(days=5)
    res = calculate_sliding_expiration(created_at, expires_at, now)
    assert res == now + timedelta(days=14)

    # 3. 85 days since creation, 3 days left -> extends but capped at 90 days
    created_at_old = now - timedelta(days=85)
    expires_at_old = now + timedelta(days=3)
    res = calculate_sliding_expiration(created_at_old, expires_at_old, now)
    # 85 + 5 days remaining to reach 90 ceiling
    assert res == created_at_old + timedelta(days=90)


def test_get_current_session_bearer_and_legacy_tokens(db_session: Session):
    now = _utcnow()
    # 1. Create a regular session
    tok = "standard-session-token"
    sess = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token(tok),
        display_name="Standard User",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db_session.add(sess)
    db_session.commit()

    # Authenticate via Bearer header
    resolved = get_current_session(
        authorization=f"Bearer {tok}",
        x_workspace_token=None,
        db=db_session,
    )
    assert resolved.id == sess.id
    assert resolved.display_name == "Standard User"

    # 2. Test legacy workspace capability token fallback
    legacy_tok = "legacy-cap-token-123"
    ws = Workspace(
        id=_new_uuid(),
        name="Legacy Workspace",
        owner_type="capability",
        token_hash=hash_token(legacy_tok),
        created_at=now,
    )
    db_session.add(ws)
    db_session.commit()

    # Call with X-Workspace-Token
    legacy_resolved = get_current_session(
        authorization=None,
        x_workspace_token=legacy_tok,
        db=db_session,
    )
    assert legacy_resolved.is_legacy is True
    # Verify legacy session has workspace_members link as owner
    wm = db_session.query(WorkspaceMember).filter_by(workspace_id=ws.id, session_id=legacy_resolved.id).one_or_none()
    assert wm is not None
    assert wm.role == "owner"

    # 3. Missing credentials
    with pytest.raises(AppError) as exc_missing:
        get_current_session(authorization=None, x_workspace_token=None, db=db_session)
    assert exc_missing.value.code == "AUTHENTICATION_REQUIRED"

    # 4. Invalid credentials
    with pytest.raises(AppError) as exc_invalid:
        get_current_session(authorization="Bearer bad-tok", x_workspace_token=None, db=db_session)
    assert exc_invalid.value.code == "INVALID_CREDENTIALS"

    # 5. Expired session
    expired_tok = "expired-token"
    expired_sess = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token(expired_tok),
        display_name="Expired User",
        is_legacy=False,
        created_at=now - timedelta(days=40),
        last_seen_at=now - timedelta(days=10),
        expires_at=now - timedelta(days=1),
    )
    db_session.add(expired_sess)
    db_session.commit()

    with pytest.raises(AppError) as exc_exp:
        get_current_session(authorization=f"Bearer {expired_tok}", x_workspace_token=None, db=db_session)
    assert exc_exp.value.code == "SESSION_EXPIRED"


def test_rbac_resolution_matrix(db_session: Session):
    """
    Test all 8 cases in the Section 2.2 Effective Role Matrix:
    owner (3) > editor (2) > viewer (1) > none (0)
    R_eff = max(R_W, R_P)
    """
    now = _utcnow()
    # Create workspace and project
    ws = Workspace(
        id=_new_uuid(),
        name="RBAC Workspace",
        owner_type="capability",
        token_hash=hash_token("test-ws-tok"),
        created_at=now,
    )
    db_session.add(ws)
    db_session.flush()

    proj = Project(
        id=_new_uuid(),
        workspace_id=ws.id,
        name="Test Project",
        current_revision=1,
        circuit_json='{"schema_version":"1.0"}',
        created_at=now,
        updated_at=now,
    )
    db_session.add(proj)
    db_session.commit()

    def make_session(name: str) -> SessionModel:
        sess = SessionModel(
            id=_new_uuid(),
            token_hash=hash_token(f"tok-{name}"),
            display_name=name,
            expires_at=now + timedelta(days=30),
        )
        db_session.add(sess)
        db_session.commit()
        return sess

    # Case 1: Owner (3), None (0) -> Owner
    s1 = make_session("s1")
    db_session.add(WorkspaceMember(workspace_id=ws.id, session_id=s1.id, role="owner"))
    db_session.commit()
    role, _ = get_effective_project_role(s1, proj.id, db_session)
    assert role == "owner"

    # Case 2: Owner (3), Viewer (1) -> Owner (Owner cannot be downgraded on own assets)
    s2 = make_session("s2")
    db_session.add(WorkspaceMember(workspace_id=ws.id, session_id=s2.id, role="owner"))
    db_session.add(ProjectMember(project_id=proj.id, session_id=s2.id, role="viewer"))
    db_session.commit()
    role, _ = get_effective_project_role(s2, proj.id, db_session)
    assert role == "owner"

    # Case 3: Editor (2), None (0) -> Editor
    s3 = make_session("s3")
    db_session.add(WorkspaceMember(workspace_id=ws.id, session_id=s3.id, role="editor"))
    db_session.commit()
    role, _ = get_effective_project_role(s3, proj.id, db_session)
    assert role == "editor"

    # Case 4: Viewer (1), Editor (2) -> Editor (Project grant escalates)
    s4 = make_session("s4")
    db_session.add(WorkspaceMember(workspace_id=ws.id, session_id=s4.id, role="viewer"))
    db_session.add(ProjectMember(project_id=proj.id, session_id=s4.id, role="editor"))
    db_session.commit()
    role, _ = get_effective_project_role(s4, proj.id, db_session)
    assert role == "editor"

    # Case 5: Editor (2), Viewer (1) -> Editor (Workspace privilege prevails)
    s5 = make_session("s5")
    db_session.add(WorkspaceMember(workspace_id=ws.id, session_id=s5.id, role="editor"))
    db_session.add(ProjectMember(project_id=proj.id, session_id=s5.id, role="viewer"))
    db_session.commit()
    role, _ = get_effective_project_role(s5, proj.id, db_session)
    assert role == "editor"

    # Case 6: None (0), Editor (2) -> Editor (Guest invited strictly to this project)
    s6 = make_session("s6")
    db_session.add(ProjectMember(project_id=proj.id, session_id=s6.id, role="editor"))
    db_session.commit()
    role, _ = get_effective_project_role(s6, proj.id, db_session)
    assert role == "editor"

    # Case 7: None (0), Viewer (1) -> Viewer
    s7 = make_session("s7")
    db_session.add(ProjectMember(project_id=proj.id, session_id=s7.id, role="viewer"))
    db_session.commit()
    role, _ = get_effective_project_role(s7, proj.id, db_session)
    assert role == "viewer"

    # Case 8: None (0), None (0) -> Raises 404 (does not leak project existence)
    s8 = make_session("s8")
    with pytest.raises(AppError) as exc_info:
        get_effective_project_role(s8, proj.id, db_session)
    assert exc_info.value.code == "PROJECT_NOT_FOUND"
    assert exc_info.value.status_code == 404


def test_effective_workspace_role(db_session: Session):
    now = _utcnow()
    ws = Workspace(
        id=_new_uuid(),
        name="WS Role Test",
        owner_type="capability",
        token_hash=hash_token("test-ws-role-tok"),
        created_at=now,
    )
    db_session.add(ws)
    db_session.commit()

    sess = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token("tok-owner"),
        display_name="Owner",
        expires_at=now + timedelta(days=30),
    )
    db_session.add(sess)
    db_session.add(WorkspaceMember(workspace_id=ws.id, session_id=sess.id, role="owner"))
    db_session.commit()

    role, _ = get_effective_workspace_role(sess, ws.id, db_session)
    assert role == "owner"

    unrelated_sess = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token("tok-unrelated"),
        display_name="Stranger",
        expires_at=now + timedelta(days=30),
    )
    db_session.add(unrelated_sess)
    db_session.commit()

    with pytest.raises(AppError) as exc_info:
        get_effective_workspace_role(unrelated_sess, ws.id, db_session)
    assert exc_info.value.code == "WORKSPACE_NOT_FOUND"
