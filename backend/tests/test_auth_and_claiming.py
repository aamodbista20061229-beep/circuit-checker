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
