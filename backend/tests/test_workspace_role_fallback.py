"""Regression tests for workspace ownership resolution without WorkspaceMember record."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core.auth import generate_secure_token, hash_token
from app.core.config import Settings
from app.db.models import (
    Base,
    Project,
    ProjectMember,
    SessionModel,
    User,
    Workspace,
    WorkspaceMember,
    _new_uuid,
    _utcnow,
)
from app.db.session import create_db_engine, create_mutation_engine, get_db
import app.db.session as session_module
from app.main import create_app


def _two_terms(cid: str) -> list[dict]:
    return [
        {"id": f"{cid}_1", "name": "1", "order": 0},
        {"id": f"{cid}_2", "name": "2", "order": 1},
    ]


def _term_ref(cid: str, tid: str) -> dict:
    return {"kind": "terminal", "component_id": cid, "terminal_id": tid}


def _junc_ref(jid: str) -> dict:
    return {"kind": "junction", "junction_id": jid}


def _sample_circuit(name: str = "Test Circuit") -> dict:
    return {
        "schema_version": "1.0",
        "circuit_id": "test_ownership_circuit",
        "metadata": {"name": name},
        "analysis": {"mode": "dc"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "test_ownership_fallback.db"
    db_url = f"sqlite:///{db_file}"
    engine = create_db_engine(db_url)
    mutation_engine = create_mutation_engine(db_url)
    Base.metadata.create_all(bind=engine)

    TestingSession = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    settings = Settings(
        app_env="test",
        database_url=db_url,
        cors_origins=["http://localhost:5173"],
    )
    app = create_app(settings)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    session_module._SESSION_FACTORY = TestingSession
    session_module._MUTATION_ENGINE = mutation_engine
    session_module._ENGINE = engine

    with TestClient(app) as test_client:
        yield test_client, TestingSession

    app.dependency_overrides.clear()


def test_guest_owned_workspace_without_member_row_publishes_and_invites(client):
    test_client, session_factory = client
    db = session_factory()
    now = _utcnow()

    # 1. Create a guest session
    guest_token = generate_secure_token()
    guest_hash = hash_token(guest_token)
    guest_session = SessionModel(
        id=_new_uuid(),
        token_hash=guest_hash,
        display_name="Guest Alice",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(guest_session)
    db.flush()

    # 2. Create a guest-owned workspace WITHOUT adding a WorkspaceMember row
    guest_ws = Workspace(
        id=_new_uuid(),
        name="Alice's Workspace",
        owner_type="guest",
        owner_id=guest_session.id,
        token_hash=hash_token(generate_secure_token()),
        created_at=now,
    )
    db.add(guest_ws)
    db.commit()

    # Verify no WorkspaceMember row exists for this session
    assert db.query(WorkspaceMember).filter_by(session_id=guest_session.id).count() == 0
    db.close()

    # 3. Publish a project without specifying workspace_id (simulates Share modal publishProject)
    headers = {"X-Session-Token": guest_token}
    res = test_client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "Untitled Circuit", "circuit": _sample_circuit()},
    )
    assert res.status_code == 201, f"Failed with {res.status_code}: {res.text}"
    project_data = res.json()
    project_id = project_data["id"]
    assert project_data["workspace_id"] == guest_ws.id
    assert project_data["current_revision"] == 1

    # 4. Generate project invitation link for the newly published project
    inv_res = test_client.post(
        f"/api/v1/projects/{project_id}/invitations",
        headers=headers,
        json={"role": "editor", "expiry_days": 7},
    )
    assert inv_res.status_code == 201, f"Failed with {inv_res.status_code}: {inv_res.text}"
    inv_data = inv_res.json()
    assert inv_data["target_project_id"] == project_id
    assert inv_data["role"] == "editor"
    assert "invitation_token" in inv_data

    # 5. Verify the project appears in list_projects for this guest
    list_res = test_client.get("/api/v1/projects", headers=headers)
    assert list_res.status_code == 200
    listed = list_res.json()
    assert any(p["id"] == project_id for p in listed)


def test_registered_user_workspace_ownership_without_member_row(client):
    test_client, session_factory = client
    db = session_factory()
    now = _utcnow()

    # 1. Create a registered user and user-owned workspace
    user_id = _new_uuid()
    user = User(
        id=user_id,
        email="owner@example.com",
        password_hash="fake_hash",
        display_name="Owner User",
        created_at=now,
    )
    db.add(user)
    db.flush()

    user_ws = Workspace(
        id=_new_uuid(),
        name="Owner User's Workspace",
        owner_type="user",
        owner_id=user_id,
        token_hash=hash_token(generate_secure_token()),
        created_at=now,
    )
    db.add(user_ws)
    db.flush()

    # 2. Create a session for this user WITHOUT adding a WorkspaceMember row
    user_token = generate_secure_token()
    user_session = SessionModel(
        id=_new_uuid(),
        user_id=user_id,
        token_hash=hash_token(user_token),
        display_name="Owner User",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(user_session)
    db.commit()

    # Verify no WorkspaceMember row exists for this session
    assert db.query(WorkspaceMember).filter_by(session_id=user_session.id).count() == 0
    db.close()

    # 3. Create project without specifying workspace_id
    headers = {"X-Session-Token": user_token}
    res = test_client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "User Project", "circuit": _sample_circuit()},
    )
    assert res.status_code == 201, f"Failed with {res.status_code}: {res.text}"
    project_data = res.json()
    assert project_data["workspace_id"] == user_ws.id


def test_different_guest_cannot_access_or_publish_to_workspace(client):
    test_client, session_factory = client
    db = session_factory()
    now = _utcnow()

    # Guest Alice
    token_a = generate_secure_token()
    sess_a = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token(token_a),
        display_name="Alice",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(sess_a)
    db.flush()

    ws_a = Workspace(
        id=_new_uuid(),
        name="Alice WS",
        owner_type="guest",
        owner_id=sess_a.id,
        token_hash=hash_token(generate_secure_token()),
        created_at=now,
    )
    db.add(ws_a)

    # Guest Bob (stranger)
    token_b = generate_secure_token()
    sess_b = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token(token_b),
        display_name="Bob",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(sess_b)
    db.commit()
    db.close()

    # Bob attempts to publish a project directly into Alice's workspace
    res = test_client.post(
        f"/api/v1/projects?workspace_id={ws_a.id}",
        headers={"X-Session-Token": token_b},
        json={"name": "Intruder Circuit", "circuit": _sample_circuit()},
    )
    # Must reject with 404 WORKSPACE_NOT_FOUND (not leaking existence)
    assert res.status_code == 404
    data = res.json()
    code = data.get("error", {}).get("code") or data.get("code")
    assert code == "WORKSPACE_NOT_FOUND"


def test_different_guest_cannot_invite_or_view_projects_in_workspace(client):
    test_client, session_factory = client
    db = session_factory()
    now = _utcnow()

    # Guest Alice creates a project
    token_a = generate_secure_token()
    sess_a = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token(token_a),
        display_name="Alice",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(sess_a)
    db.flush()

    ws_a = Workspace(
        id=_new_uuid(),
        name="Alice WS",
        owner_type="guest",
        owner_id=sess_a.id,
        token_hash=hash_token(generate_secure_token()),
        created_at=now,
    )
    db.add(ws_a)
    db.commit()
    db.close()

    # Alice publishes project
    res_a = test_client.post(
        "/api/v1/projects",
        headers={"X-Session-Token": token_a},
        json={"name": "Alice Circuit", "circuit": _sample_circuit()},
    )
    assert res_a.status_code == 201
    project_id = res_a.json()["id"]

    # Bob (unrelated)
    db = session_factory()
    token_b = generate_secure_token()
    sess_b = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token(token_b),
        display_name="Bob",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(sess_b)
    db.commit()
    db.close()

    # Bob attempts to create an invitation for Alice's project
    inv_res = test_client.post(
        f"/api/v1/projects/{project_id}/invitations",
        headers={"X-Session-Token": token_b},
        json={"role": "editor", "expiry_days": 7},
    )
    assert inv_res.status_code == 404
    inv_err = inv_res.json()
    code = inv_err.get("error", {}).get("code") or inv_err.get("code")
    assert code == "PROJECT_NOT_FOUND"

    # Bob's project list should not contain Alice's project
    list_res = test_client.get("/api/v1/projects", headers={"X-Session-Token": token_b})
    assert list_res.status_code == 200
    assert not any(p["id"] == project_id for p in list_res.json())


def test_existing_workspace_member_roles_preserved(client):
    test_client, session_factory = client
    db = session_factory()
    now = _utcnow()

    # Workspace owned by capability token
    ws = Workspace(
        id=_new_uuid(),
        name="Team WS",
        owner_type="capability",
        token_hash=hash_token(generate_secure_token()),
        created_at=now,
    )
    db.add(ws)
    db.flush()

    # Viewer session
    tok_viewer = generate_secure_token()
    sess_viewer = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token(tok_viewer),
        display_name="Viewer",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(sess_viewer)
    db.flush()
    db.add(WorkspaceMember(id=_new_uuid(), workspace_id=ws.id, session_id=sess_viewer.id, role="viewer", created_at=now))

    # Editor session
    tok_editor = generate_secure_token()
    sess_editor = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token(tok_editor),
        display_name="Editor",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(sess_editor)
    db.flush()
    db.add(WorkspaceMember(id=_new_uuid(), workspace_id=ws.id, session_id=sess_editor.id, role="editor", created_at=now))

    db.commit()
    db.close()

    # Viewer cannot create project in workspace
    res_v = test_client.post(
        f"/api/v1/projects?workspace_id={ws.id}",
        headers={"X-Session-Token": tok_viewer},
        json={"name": "Viewer Circuit", "circuit": _sample_circuit()},
    )
    assert res_v.status_code == 403
    v_err = res_v.json()
    code_v = v_err.get("error", {}).get("code") or v_err.get("code")
    assert code_v == "INSUFFICIENT_PERMISSIONS"

    # Editor can create project in workspace
    res_e = test_client.post(
        f"/api/v1/projects?workspace_id={ws.id}",
        headers={"X-Session-Token": tok_editor},
        json={"name": "Editor Circuit", "circuit": _sample_circuit()},
    )
    assert res_e.status_code == 201


def test_transaction_rollback_and_error_handling(client):
    test_client, session_factory = client
    db = session_factory()
    now = _utcnow()

    # Guest session & workspace
    tok = generate_secure_token()
    sess = SessionModel(
        id=_new_uuid(),
        token_hash=hash_token(tok),
        display_name="Rollback Guest",
        is_legacy=False,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=30),
    )
    db.add(sess)
    db.flush()

    ws = Workspace(
        id=_new_uuid(),
        name="Rollback WS",
        owner_type="guest",
        owner_id=sess.id,
        token_hash=hash_token(generate_secure_token()),
        created_at=now,
    )
    db.add(ws)
    db.commit()
    db.close()

    # Attempt to publish project with invalid payload (missing required circuit field)
    res = test_client.post(
        "/api/v1/projects",
        headers={"X-Session-Token": tok},
        json={"name": "Broken Circuit", "circuit": {"invalid": "data"}},
    )
    assert res.status_code in (400, 422)

    # Verify no partial project was inserted
    db = session_factory()
    assert db.query(Project).filter_by(workspace_id=ws.id).count() == 0
    db.close()
