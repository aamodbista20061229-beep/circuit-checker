"""API contract, persistence, workspace isolation, and simulation endpoint tests."""

import re
from pathlib import Path
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.db.models import Base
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


def _valid_rc_circuit(voltage: float = 10.0) -> dict:
    return {
        "schema_version": "1.0",
        "circuit_id": "rc_api",
        "metadata": {"name": "RC API"},
        "analysis": {"mode": "dc"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": voltage}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6, "initial_voltage": 0.0}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("C1", "C1_1")},
            {"id": "w3", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }


@pytest.fixture()
def api_client(tmp_path: Path):
    db_file = tmp_path / "test_api.db"
    engine = create_db_engine(f"sqlite:///{db_file}")
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    old_mutation_engine = session_module._mutation_engine
    old_engine = session_module._engine
    old_session_local = session_module._SessionLocal

    session_module._mutation_engine = create_mutation_engine(f"sqlite:///{db_file}")
    session_module._engine = engine
    session_module._SessionLocal = TestingSession

    app = create_app(Settings(app_env="test", database_url=f"sqlite:///{db_file}"))

    def _override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client:
            yield client
    finally:
        session_module._mutation_engine = old_mutation_engine
        session_module._engine = old_engine
        session_module._SessionLocal = old_session_local


def test_workspace_isolation_and_project_crud_and_revisions(api_client: TestClient) -> None:
    ws1 = api_client.post("/api/v1/workspaces", json={"name": "WS 1"})
    assert ws1.status_code == 201
    tok1 = ws1.json()["workspace_token"]

    ws2 = api_client.post("/api/v1/workspaces", json={"name": "WS 2"})
    assert ws2.status_code == 201
    tok2 = ws2.json()["workspace_token"]

    # Missing/invalid token rejected
    assert api_client.get("/api/v1/projects").status_code == 401
    assert api_client.get("/api/v1/projects", headers={"X-Workspace-Token": "wrong"}).status_code == 403

    # Create project in WS 1
    p_resp = api_client.post(
        "/api/v1/projects",
        headers={"X-Workspace-Token": tok1},
        json={"name": "My RC", "circuit": _valid_rc_circuit(10.0)},
    )
    assert p_resp.status_code == 201
    proj = p_resp.json()
    pid = proj["id"]
    assert proj["current_revision"] == 1

    # WS 2 cannot see or access WS 1's project
    assert api_client.get("/api/v1/projects", headers={"X-Workspace-Token": tok2}).json() == []
    assert api_client.get(f"/api/v1/projects/{pid}", headers={"X-Workspace-Token": tok2}).status_code == 404

    # Update to revision 2
    u_resp = api_client.put(
        f"/api/v1/projects/{pid}",
        headers={"X-Workspace-Token": tok1},
        json={"circuit": _valid_rc_circuit(20.0), "expected_revision": 1},
    )
    assert u_resp.status_code == 200
    assert u_resp.json()["current_revision"] == 2

    # Stale expected_revision returns 409
    stale = api_client.put(
        f"/api/v1/projects/{pid}",
        headers={"X-Workspace-Token": tok1},
        json={"circuit": _valid_rc_circuit(30.0), "expected_revision": 1},
    )
    assert stale.status_code == 409

    # Historical revision 1 simulation still uses 10V
    sim_r1 = api_client.post(
        f"/api/v1/projects/{pid}/simulate",
        headers={"X-Workspace-Token": tok1},
        json={"revision": 1},
    )
    assert sim_r1.status_code == 200
    assert sim_r1.json()["revision"] == 1
    assert sim_r1.json()["result"]["component_voltages"]["V1"] == 10.0

    # Delete project
    assert api_client.delete(f"/api/v1/projects/{pid}", headers={"X-Workspace-Token": tok1}).status_code == 204
    assert api_client.get(f"/api/v1/projects/{pid}", headers={"X-Workspace-Token": tok1}).status_code == 404


def test_dc_ac_transient_simulation_and_ngspice_verification(api_client: TestClient) -> None:
    tok = api_client.post("/api/v1/workspaces", json={"name": "Sim WS"}).json()["workspace_token"]
    pid = api_client.post(
        "/api/v1/projects",
        headers={"X-Workspace-Token": tok},
        json={"name": "Sim RC", "circuit": _valid_rc_circuit(10.0)},
    ).json()["id"]

    # DC with ngspice verification
    dc_sim = api_client.post(
        f"/api/v1/projects/{pid}/simulate",
        headers={"X-Workspace-Token": tok},
        json={"verify_with_ngspice": True},
    )
    assert dc_sim.status_code == 200
    body = dc_sim.json()
    assert body["status"] == "completed"
    assert body["verification"]["status"] == "verified"

    # Transient via analysis_override
    tr_sim = api_client.post(
        f"/api/v1/projects/{pid}/simulate",
        headers={"X-Workspace-Token": tok},
        json={
            "analysis_override": {"mode": "transient", "t_stop_s": 0.002, "t_step_s": 0.0005},
        },
    )
    assert tr_sim.status_code == 200
    assert tr_sim.json()["mode"] == "transient"
    assert tr_sim.json()["result"]["time_points"][-1] == 0.002


def test_failed_simulation_persisted_and_retrievable(api_client: TestClient) -> None:
    tok = api_client.post("/api/v1/workspaces", json={"name": "Fail WS"}).json()["workspace_token"]
    ungrounded = {
        "schema_version": "1.0",
        "circuit_id": "ungrounded_api",
        "metadata": {"name": "Ungrounded"},
        "analysis": {"mode": "dc"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
        ],
    }
    pid = api_client.post(
        "/api/v1/projects",
        headers={"X-Workspace-Token": tok},
        json={"name": "Bad", "circuit": ungrounded},
    ).json()["id"]

    fail_resp = api_client.post(
        f"/api/v1/projects/{pid}/simulate",
        headers={"X-Workspace-Token": tok},
        json={},
    )
    assert fail_resp.status_code == 422
    msg = fail_resp.json()["error"]["message"]
    m = re.search(r"run_id=([0-9a-f-]+)", msg)
    assert m is not None
    run_id = m.group(1)

    stored = api_client.get(
        f"/api/v1/projects/{pid}/simulations/{run_id}",
        headers={"X-Workspace-Token": tok},
    )
    assert stored.status_code == 200
    assert stored.json()["status"] == "failed"
    assert stored.json()["result"] is None
    assert stored.json()["error"]["code"] == "SINGULAR_CIRCUIT"


def test_simulation_result_includes_connectivity_contract(api_client: TestClient) -> None:
    tok = api_client.post("/api/v1/workspaces", json={"name": "Contract WS"}).json()[
        "workspace_token"
    ]
    pid = api_client.post(
        "/api/v1/projects",
        headers={"X-Workspace-Token": tok},
        json={"name": "Contract RC", "circuit": _valid_rc_circuit(10.0)},
    ).json()["id"]

    body = api_client.post(
        f"/api/v1/projects/{pid}/simulate",
        headers={"X-Workspace-Token": tok},
        json={},
    ).json()
    assert body["status"] == "completed"

    result = body["result"]
    connectivity = result["connectivity"]
    assert set(result["node_voltages"]) == set(connectivity["nodes"])

    expected_terms = {
        (component["id"], terminal["id"])
        for component in _valid_rc_circuit()["components"]
        for terminal in component["terminals"]
    }
    mapped_terms = {
        (component_id, terminal_id)
        for component_id, terminals in connectivity["terminal_nodes"].items()
        for terminal_id in terminals
    }
    assert mapped_terms == expected_terms
    assert set(connectivity["junction_nodes"]) == {"j0"}


def test_project_api_schema_contract_enforcement(api_client: TestClient) -> None:
    tok = api_client.post("/api/v1/workspaces", json={"name": "Contract WS"}).json()[
        "workspace_token"
    ]

    # 1. Project creation rejects circuit_data and metadata_json (extra fields forbidden)
    bad_create = api_client.post(
        "/api/v1/projects",
        headers={"X-Workspace-Token": tok},
        json={
            "name": "Bad Project",
            "circuit_data": _valid_rc_circuit(10.0),
            "metadata_json": {"presentation": {}},
        },
    )
    assert bad_create.status_code == 422

    # 2. Project creation accepts name, circuit and returns exact ProjectResponse
    good_create = api_client.post(
        "/api/v1/projects",
        headers={"X-Workspace-Token": tok},
        json={"name": "Good Project", "circuit": _valid_rc_circuit(10.0)},
    )
    assert good_create.status_code == 201
    created = good_create.json()
    assert "id" in created
    assert "workspace_id" in created
    assert "name" in created
    assert "current_revision" in created
    assert created["current_revision"] == 1
    assert "circuit" in created
    assert "created_at" in created
    assert "updated_at" in created
    assert "circuit_data" not in created
    assert "current_revision_number" not in created
    assert "metadata_json" not in created

    pid = created["id"]

    # 3. Project update rejects circuit_data and metadata_json
    bad_update = api_client.put(
        f"/api/v1/projects/{pid}",
        headers={"X-Workspace-Token": tok},
        json={
            "name": "Bad Update",
            "circuit_data": _valid_rc_circuit(12.0),
            "expected_revision": 1,
        },
    )
    assert bad_update.status_code == 422

    # 4. Project update accepts circuit and expected_revision, increments revision
    good_update = api_client.put(
        f"/api/v1/projects/{pid}",
        headers={"X-Workspace-Token": tok},
        json={"name": "Updated Project", "circuit": _valid_rc_circuit(12.0), "expected_revision": 1},
    )
    assert good_update.status_code == 200
    updated = good_update.json()
    assert updated["current_revision"] == 2
    assert "circuit" in updated

    # 5. List projects returns ProjectSummaryResponse with current_revision
    listed = api_client.get(
        "/api/v1/projects",
        headers={"X-Workspace-Token": tok},
    ).json()
    assert len(listed) >= 1
    assert any(p["id"] == pid and p["current_revision"] == 2 for p in listed)

