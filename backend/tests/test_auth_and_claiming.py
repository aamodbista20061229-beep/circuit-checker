"""Tests for Task 17: User accounts, PBKDF2 authentication, and safe guest project claiming."""

from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core.auth import (
    hash_password,
    normalize_email,
    validate_password,
    verify_password,
)
from app.core.config import Settings
from app.core.exceptions import AppError
from app.db.models import (
    Base,
    Project,
    ProjectMember,
    ProjectRevision,
    SessionModel,
    User,
    Workspace,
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
        "circuit_id": "test_auth_circuit",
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
    db_file = tmp_path / "test_auth_claim.db"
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
        yield test_client

    app.dependency_overrides.clear()


# ==============================================================================
# 1. Password Hashing & Verification Tests
# ==============================================================================

def test_password_hashing_and_verification():
    pw = "SuperSecret123!"
    h1 = hash_password(pw)
    h2 = hash_password(pw)

    # Salted hashes must differ
    assert h1 != h2
    assert h1.startswith("pbkdf2_sha256$600000$")

    # Correct password verifies
    assert verify_password(pw, h1) is True
    assert verify_password(pw, h2) is True

    # Incorrect password fails
    assert verify_password("WrongPassword!", h1) is False
    assert verify_password("", h1) is False

    # Malformed hash fails safely
    assert verify_password(pw, "invalid_hash_string") is False
    assert verify_password(pw, "md5$1$abc$def") is False


def test_email_normalization_and_validation():
    assert normalize_email("  User@Example.COM  ") == "user@example.com"
    assert normalize_email("alice.bob+circuit@sub.domain.org") == "alice.bob+circuit@sub.domain.org"

    with pytest.raises(AppError) as exc_info:
        normalize_email("not-an-email")
    assert exc_info.value.code == "INVALID_EMAIL"

    with pytest.raises(AppError) as exc_info2:
        normalize_email("")
    assert exc_info2.value.code == "INVALID_EMAIL"


def test_password_validation():
    assert validate_password("12345678") == "12345678"

    with pytest.raises(AppError) as exc_info:
        validate_password("short")
    assert exc_info.value.code == "INVALID_PASSWORD"


# ==============================================================================
# 2. Registration & Login API Tests
# ==============================================================================

def test_user_registration_success(client: TestClient):
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": "Engineer1@Example.COM",
            "password": "Password123!",
            "display_name": "Engineer Alice",
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert "token" in data
    assert data["display_name"] == "Engineer Alice"
    assert data["user"]["email"] == "engineer1@example.com"
    assert data["user"]["display_name"] == "Engineer Alice"
    assert data["claimable_projects_count"] == 0


def test_user_registration_duplicate_email(client: TestClient):
    payload = {
        "email": "dup@example.com",
        "password": "Password123!",
        "display_name": "User One",
    }
    r1 = client.post("/api/v1/auth/register", json=payload)
    assert r1.status_code == 201

    r2 = client.post("/api/v1/auth/register", json=payload)
    assert r2.status_code == 409
    assert r2.json()["error"]["code"] == "EMAIL_ALREADY_REGISTERED"


def test_user_login_success_and_logout(client: TestClient):
    # Register
    client.post(
        "/api/v1/auth/register",
        json={
            "email": "bob@example.com",
            "password": "BobPassword999",
            "display_name": "Bob",
        },
    )

    # Login
    login_resp = client.post(
        "/api/v1/auth/login",
        json={
            "email": "BOB@EXAMPLE.COM",
            "password": "BobPassword999",
        },
    )
    assert login_resp.status_code == 200
    token = login_resp.json()["token"]
    assert token

    # Check /me with valid token
    me_resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["user"]["email"] == "bob@example.com"

    # Logout
    logout_resp = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert logout_resp.status_code == 200

    # Token should now be revoked
    me_after_logout = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_after_logout.status_code == 401
    assert me_after_logout.json()["error"]["code"] == "SESSION_REVOKED"


def test_user_login_invalid_credentials(client: TestClient):
    resp = client.post(
        "/api/v1/auth/login",
        json={
            "email": "unknown@example.com",
            "password": "AnyPassword123",
        },
    )
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "INVALID_CREDENTIALS"


# ==============================================================================
# 3. Guest Project Claiming Tests
# ==============================================================================

def test_claim_guest_projects_atomic_and_safe(client: TestClient):
    # 1. Create a guest session
    guest_res = client.post("/api/v1/sessions/guest", json={"display_name": "Guest Builder"})
    assert guest_res.status_code == 201
    guest_token = guest_res.json()["session_token"]
    guest_headers = {"Authorization": f"Bearer {guest_token}"}

    # 2. Create two projects under the guest session
    p1_res = client.post(
        "/api/v1/projects",
        json={"name": "Filter Project", "circuit": _sample_circuit("Filter Project")},
        headers=guest_headers,
    )
    assert p1_res.status_code == 201
    p1_id = p1_res.json()["id"]

    p2_res = client.post(
        "/api/v1/projects",
        json={"name": "Amplifier Project", "circuit": _sample_circuit("Amplifier Project")},
        headers=guest_headers,
    )
    assert p2_res.status_code == 201
    p2_id = p2_res.json()["id"]

    # 3. Register user account
    user_res = client.post(
        "/api/v1/auth/register",
        json={
            "email": "charlie@example.com",
            "password": "CharliePassword123",
            "display_name": "Charlie",
        },
    )
    assert user_res.status_code == 201
    user_token = user_res.json()["token"]
    user_headers = {"Authorization": f"Bearer {user_token}"}

    # User initially has 0 projects
    list_before = client.get("/api/v1/projects", headers=user_headers).json()
    assert len(list_before) == 0

    # 4. Claim guest session into Charlie's account
    claim_res = client.post(
        "/api/v1/projects/claim",
        json={"guest_session_token": guest_token},
        headers=user_headers,
    )
    assert claim_res.status_code == 200
    claim_data = claim_res.json()
    assert claim_data["claimed_count"] == 2
    claimed_ids = {p["id"] for p in claim_data["projects"]}
    assert p1_id in claimed_ids
    assert p2_id in claimed_ids

    # 5. User now sees both projects with owner role
    list_after = client.get("/api/v1/projects", headers=user_headers).json()
    assert len(list_after) == 2
    for p in list_after:
        assert p["role"] == "owner"

    # 6. Guest session is revoked and cannot be claimed again by another account
    user2_res = client.post(
        "/api/v1/auth/register",
        json={
            "email": "david@example.com",
            "password": "DavidPassword123",
            "display_name": "David",
        },
    )
    david_headers = {"Authorization": f"Bearer {user2_res.json()['token']}"}

    second_claim = client.post(
        "/api/v1/projects/claim",
        json={"guest_session_token": guest_token},
        headers=david_headers,
    )
    assert second_claim.status_code == 403
    assert second_claim.json()["error"]["code"] == "ALREADY_CLAIMED"


def test_claim_with_name_collision_resolves_safely(client: TestClient):
    # 1. Create guest session with project named "RC Oscillator"
    guest_res = client.post("/api/v1/sessions/guest", json={"display_name": "Guest 2"})
    guest_token = guest_res.json()["session_token"]
    guest_headers = {"Authorization": f"Bearer {guest_token}"}

    client.post(
        "/api/v1/projects",
        json={"name": "RC Oscillator", "circuit": _sample_circuit("RC Oscillator")},
        headers=guest_headers,
    )

    # 2. Register user who ALREADY has a project named "RC Oscillator"
    reg_res = client.post(
        "/api/v1/auth/register",
        json={
            "email": "eve@example.com",
            "password": "EvePassword123",
            "display_name": "Eve",
        },
    )
    user_token = reg_res.json()["token"]
    user_headers = {"Authorization": f"Bearer {user_token}"}

    client.post(
        "/api/v1/projects",
        json={"name": "RC Oscillator", "circuit": _sample_circuit("RC Oscillator")},
        headers=user_headers,
    )

    # 3. Claim guest projects
    claim_res = client.post(
        "/api/v1/projects/claim",
        json={"guest_session_token": guest_token},
        headers=user_headers,
    )
    assert claim_res.status_code == 200
    claim_data = claim_res.json()
    assert claim_data["claimed_count"] == 1
    claimed_proj = claim_data["projects"][0]
    assert claimed_proj["original_name"] == "RC Oscillator"
    assert claimed_proj["name"] == "RC Oscillator (Claimed)"

    # 4. User should have both without overwrite
    user_projects = client.get("/api/v1/projects", headers=user_headers).json()
    names = {p["name"] for p in user_projects}
    assert "RC Oscillator" in names
    assert "RC Oscillator (Claimed)" in names


def test_rename_and_delete_project(client: TestClient):
    # Register user
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": "frank@example.com", "password": "Password123!", "display_name": "Frank"},
    ).json()
    headers = {"Authorization": f"Bearer {reg['token']}"}

    # Create project
    proj = client.post(
        "/api/v1/projects",
        json={"name": "Old Name", "circuit": _sample_circuit("Old Name")},
        headers=headers,
    ).json()
    p_id = proj["id"]

    # Rename
    renamed = client.patch(
        f"/api/v1/projects/{p_id}/rename",
        json={"name": "New Name"},
        headers=headers,
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "New Name"

    # Delete
    del_res = client.delete(f"/api/v1/projects/{p_id}", headers=headers)
    assert del_res.status_code == 204

    # Verify deleted
    get_res = client.get(f"/api/v1/projects/{p_id}", headers=headers)
    assert get_res.status_code == 404


def test_claim_preserves_external_project_membership(client: TestClient):
    # 1. Host user Alice creates a project
    alice_reg = client.post(
        "/api/v1/auth/register",
        json={"email": "alice@example.com", "password": "Password123!", "display_name": "Alice"},
    ).json()
    alice_headers = {"Authorization": f"Bearer {alice_reg['token']}"}

    alice_proj = client.post(
        "/api/v1/projects",
        json={"name": "Alice Project", "circuit": _sample_circuit("Alice Project")},
        headers=alice_headers,
    ).json()
    alice_proj_id = alice_proj["id"]

    # Alice creates a project-scoped invitation with role "editor"
    invite_res = client.post(
        f"/api/v1/projects/{alice_proj_id}/invitations",
        json={"role": "editor", "max_uses": 2, "expiry_days": 3},
        headers=alice_headers,
    )
    assert invite_res.status_code == 201
    invite_token = invite_res.json()["invitation_token"]

    # 2. Guest session Bob accepts the invitation
    guest_res = client.post("/api/v1/sessions/guest", json={"display_name": "Guest Bob"}).json()
    guest_token = guest_res["session_token"]
    guest_headers = {"Authorization": f"Bearer {guest_token}"}

    accept_res = client.post(
        "/api/v1/invitations/accept",
        json={"token": invite_token},
        headers=guest_headers,
    )
    assert accept_res.status_code == 200

    # Guest Bob also creates an own guest circuit
    bob_guest_circuit = client.post(
        "/api/v1/projects",
        json={"name": "Bob Guest Circuit", "circuit": _sample_circuit("Bob Guest Circuit")},
        headers=guest_headers,
    ).json()
    bob_circuit_id = bob_guest_circuit["id"]

    # 3. Bob registers an account and claims the guest session
    bob_reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "bob@example.com",
            "password": "Password123!",
            "display_name": "Bob",
            "guest_session_token": guest_token,
        },
    )
    assert bob_reg.status_code == 201
    bob_headers = {"Authorization": f"Bearer {bob_reg.json()['token']}"}

    # 4. Verify Bob has both projects in dashboard with proper roles
    bob_projects = client.get("/api/v1/projects", headers=bob_headers).json()
    proj_map = {p["id"]: p for p in bob_projects}
    assert bob_circuit_id in proj_map
    assert proj_map[bob_circuit_id]["role"] == "owner"
    assert alice_proj_id in proj_map
    assert proj_map[alice_proj_id]["role"] == "editor"

    # Bob can access and edit Alice's project as editor
    patch_res = client.patch(
        f"/api/v1/projects/{alice_proj_id}/rename",
        json={"name": "Alice Project Edited"},
        headers=bob_headers,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["name"] == "Alice Project Edited"


def test_claim_membership_duplicate_handling_and_role_merge(client: TestClient):
    # Host creates project
    host_reg = client.post(
        "/api/v1/auth/register",
        json={"email": "host@example.com", "password": "Password123!", "display_name": "Host"},
    ).json()
    host_headers = {"Authorization": f"Bearer {host_reg['token']}"}

    proj = client.post(
        "/api/v1/projects",
        json={"name": "Shared Lab", "circuit": _sample_circuit("Shared Lab")},
        headers=host_headers,
    ).json()
    proj_id = proj["id"]

    # Invites viewer and editor
    invite_v = client.post(
        f"/api/v1/projects/{proj_id}/invitations",
        json={"role": "viewer", "max_uses": 2, "expiry_days": 3},
        headers=host_headers,
    ).json()
    invite_e = client.post(
        f"/api/v1/projects/{proj_id}/invitations",
        json={"role": "editor", "max_uses": 2, "expiry_days": 3},
        headers=host_headers,
    ).json()

    # Registered user Grace registers and accepts as viewer
    grace_reg = client.post(
        "/api/v1/auth/register",
        json={"email": "grace@example.com", "password": "Password123!", "display_name": "Grace"},
    ).json()
    grace_headers = {"Authorization": f"Bearer {grace_reg['token']}"}
    client.post("/api/v1/invitations/accept", json={"token": invite_v["invitation_token"]}, headers=grace_headers)

    # Guest Grace accepted as editor
    guest_res = client.post("/api/v1/sessions/guest", json={"display_name": "Guest Grace"}).json()
    guest_token = guest_res["session_token"]
    guest_headers = {"Authorization": f"Bearer {guest_token}"}
    client.post("/api/v1/invitations/accept", json={"token": invite_e["invitation_token"]}, headers=guest_headers)

    # Grace claims the guest session
    claim_res = client.post(
        "/api/v1/projects/claim",
        json={"guest_session_token": guest_token},
        headers=grace_headers,
    )
    assert claim_res.status_code == 200

    # Role merged to editor (max(viewer, editor)), no duplicate records
    grace_projects = client.get("/api/v1/projects", headers=grace_headers).json()
    p_info = next(p for p in grace_projects if p["id"] == proj_id)
    assert p_info["role"] == "editor"


def test_claim_does_not_grant_owner_or_elevated_privileges(client: TestClient):
    # Host creates project
    host_reg = client.post(
        "/api/v1/auth/register",
        json={"email": "host2@example.com", "password": "Password123!", "display_name": "Host2"},
    ).json()
    host_headers = {"Authorization": f"Bearer {host_reg['token']}"}

    proj = client.post(
        "/api/v1/projects",
        json={"name": "Host Project", "circuit": _sample_circuit("Host Project")},
        headers=host_headers,
    ).json()
    proj_id = proj["id"]

    # Invites as editor
    invite = client.post(
        f"/api/v1/projects/{proj_id}/invitations",
        json={"role": "editor", "max_uses": 2, "expiry_days": 3},
        headers=host_headers,
    ).json()

    # Guest accepts
    guest_res = client.post("/api/v1/sessions/guest", json={"display_name": "Guest Collaborator"}).json()
    guest_token = guest_res["session_token"]
    guest_headers = {"Authorization": f"Bearer {guest_token}"}
    client.post("/api/v1/invitations/accept", json={"token": invite["invitation_token"]}, headers=guest_headers)

    # Guest registers
    user_reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "collab@example.com",
            "password": "Password123!",
            "display_name": "Collab",
            "guest_session_token": guest_token,
        },
    ).json()
    user_headers = {"Authorization": f"Bearer {user_reg['token']}"}

    # Verify collaborator cannot delete project (only owner can delete)
    del_res = client.delete(f"/api/v1/projects/{proj_id}", headers=user_headers)
    assert del_res.status_code == 403
    assert del_res.json()["error"]["code"] == "INSUFFICIENT_PERMISSIONS"


def test_claim_unauthorized_access_prevention(client: TestClient):
    # Secret project owned by third party
    charlie_reg = client.post(
        "/api/v1/auth/register",
        json={"email": "charlie@example.com", "password": "Password123!", "display_name": "Charlie"},
    ).json()
    charlie_headers = {"Authorization": f"Bearer {charlie_reg['token']}"}

    secret_proj = client.post(
        "/api/v1/projects",
        json={"name": "Secret Circuit", "circuit": _sample_circuit("Secret Circuit")},
        headers=charlie_headers,
    ).json()
    secret_id = secret_proj["id"]

    # Guest session unrelated to Charlie
    guest_res = client.post("/api/v1/sessions/guest", json={"display_name": "Guest Unrelated"}).json()
    guest_token = guest_res["session_token"]

    # User registers claiming guest session
    user_reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "user@example.com",
            "password": "Password123!",
            "display_name": "User",
            "guest_session_token": guest_token,
        },
    ).json()
    user_headers = {"Authorization": f"Bearer {user_reg['token']}"}

    # User has no access to Charlie's secret project
    res = client.get(f"/api/v1/projects/{secret_id}", headers=user_headers)
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "PROJECT_NOT_FOUND"


def test_claim_transactional_rollback_on_error(client: TestClient, monkeypatch):
    from app.api import projects as projects_api_module

    # Guest creates circuit
    guest_res = client.post("/api/v1/sessions/guest", json={"display_name": "Guest Rollback"}).json()
    guest_token = guest_res["session_token"]
    guest_headers = {"Authorization": f"Bearer {guest_token}"}

    guest_circuit = client.post(
        "/api/v1/projects",
        json={"name": "Precious Guest Circuit", "circuit": _sample_circuit("Precious")},
        headers=guest_headers,
    ).json()
    circuit_id = guest_circuit["id"]

    # Register user
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": "helen@example.com", "password": "Password123!", "display_name": "Helen"},
    ).json()
    helen_headers = {"Authorization": f"Bearer {reg['token']}"}

    # Simulate an error right before commit in _transfer_guest_projects_internal
    original_transfer = projects_api_module._transfer_guest_projects_internal

    def fail_transfer(*args, **kwargs):
        original_transfer(*args, **kwargs)
        raise RuntimeError("Simulated mid-transaction failure")

    monkeypatch.setattr(projects_api_module, "_transfer_guest_projects_internal", fail_transfer)

    # Claim attempt should raise 500 / fail and roll back transaction
    with pytest.raises(RuntimeError, match="Simulated mid-transaction failure"):
        client.post(
            "/api/v1/projects/claim",
            json={"guest_session_token": guest_token},
            headers=helen_headers,
        )

    # Verify guest circuit was NOT transferred and guest session is NOT revoked
    guest_projs = client.get("/api/v1/projects", headers=guest_headers)
    assert guest_projs.status_code == 200
    assert any(p["id"] == circuit_id for p in guest_projs.json())
