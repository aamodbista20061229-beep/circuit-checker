"""Comprehensive tests for stateless ad-hoc circuit simulation API (POST /api/v1/circuits/simulate)."""

from pathlib import Path
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.db.models import Base, Project, ProjectRevision, SimulationRun, Workspace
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


def _valid_dc_circuit(voltage: float = 10.0) -> dict:
    """Voltage divider: V1 (10V) -> R1 (1k) -> R2 (1k) -> GND."""
    return {
        "schema_version": "1.0",
        "circuit_id": "dc_divider",
        "metadata": {"name": "DC Voltage Divider"},
        "analysis": {"mode": "dc"},
        "components": [
            {
                "id": "V1",
                "designator": "V1",
                "type": "dc_voltage_source",
                "parameters": {"voltage": voltage},
                "terminals": _two_terms("V1"),
            },
            {
                "id": "R1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 1000.0},
                "terminals": _two_terms("R1"),
            },
            {
                "id": "R2",
                "designator": "R2",
                "type": "resistor",
                "parameters": {"resistance": 1000.0},
                "terminals": _two_terms("R2"),
            },
            {
                "id": "GND1",
                "designator": "GND1",
                "type": "ground",
                "parameters": {},
                "terminals": [{"id": "g", "name": "gnd", "order": 0}],
            },
        ],
        "junctions": [{"id": "j_mid"}, {"id": "j_gnd"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_mid")},
            {"id": "w3", "source": _term_ref("R2", "R2_1"), "target": _junc_ref("j_mid")},
            {"id": "w4", "source": _term_ref("R2", "R2_2"), "target": _junc_ref("j_gnd")},
            {"id": "w5", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w6", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_gnd")},
        ],
    }


def _valid_ac_circuit(frequency: float = 1000.0) -> dict:
    """AC circuit: VAC1 (10V pk, 1kHz) -> R1 (1k) -> C1 (1uF) -> GND."""
    return {
        "schema_version": "1.0",
        "circuit_id": "ac_rc",
        "metadata": {"name": "AC RC Filter"},
        "analysis": {"mode": "ac", "ac_frequency_hz": frequency},
        "components": [
            {
                "id": "VAC1",
                "designator": "VAC1",
                "type": "ac_voltage_source",
                "parameters": {"amplitude": 10.0, "frequency": frequency, "phase_deg": 0.0},
                "terminals": _two_terms("VAC1"),
            },
            {
                "id": "R1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 1000.0},
                "terminals": _two_terms("R1"),
            },
            {
                "id": "C1",
                "designator": "C1",
                "type": "capacitor",
                "parameters": {"capacitance": 1e-6},
                "terminals": _two_terms("C1"),
            },
            {
                "id": "GND1",
                "designator": "GND1",
                "type": "ground",
                "parameters": {},
                "terminals": [{"id": "g", "name": "gnd", "order": 0}],
            },
        ],
        "junctions": [{"id": "j_out"}, {"id": "j_gnd"}],
        "connections": [
            {"id": "w1", "source": _term_ref("VAC1", "VAC1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_out")},
            {"id": "w3", "source": _term_ref("C1", "C1_1"), "target": _junc_ref("j_out")},
            {"id": "w4", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w5", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w6", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_gnd")},
        ],
    }


def _valid_transient_circuit() -> dict:
    """Transient circuit: V1 (10V) -> R1 (1k) -> C1 (1uF) -> GND."""
    return {
        "schema_version": "1.0",
        "circuit_id": "tr_rc",
        "metadata": {"name": "Transient RC Step"},
        "analysis": {"mode": "transient", "t_stop_s": 0.005, "t_step_s": 0.0001},
        "components": [
            {
                "id": "V1",
                "designator": "V1",
                "type": "dc_voltage_source",
                "parameters": {"voltage": 10.0},
                "terminals": _two_terms("V1"),
            },
            {
                "id": "R1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 1000.0},
                "terminals": _two_terms("R1"),
            },
            {
                "id": "C1",
                "designator": "C1",
                "type": "capacitor",
                "parameters": {"capacitance": 1e-6, "initial_voltage": 0.0},
                "terminals": _two_terms("C1"),
            },
            {
                "id": "GND1",
                "designator": "GND1",
                "type": "ground",
                "parameters": {},
                "terminals": [{"id": "g", "name": "gnd", "order": 0}],
            },
        ],
        "junctions": [{"id": "j_out"}, {"id": "j_gnd"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_out")},
            {"id": "w3", "source": _term_ref("C1", "C1_1"), "target": _junc_ref("j_out")},
            {"id": "w4", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w5", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w6", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_gnd")},
        ],
    }


def _shorted_voltage_source_circuit() -> dict:
    """Invalid circuit: V1 terminals shorted directly to the same junction."""
    return {
        "schema_version": "1.0",
        "circuit_id": "shorted_v",
        "metadata": {"name": "Shorted Voltage Source"},
        "analysis": {"mode": "dc"},
        "components": [
            {
                "id": "V1",
                "designator": "V1",
                "type": "dc_voltage_source",
                "parameters": {"voltage": 5.0},
                "terminals": _two_terms("V1"),
            },
            {
                "id": "GND1",
                "designator": "GND1",
                "type": "ground",
                "parameters": {},
                "terminals": [{"id": "g", "name": "gnd", "order": 0}],
            },
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _junc_ref("j0")},
            {"id": "w2", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }


def _ungrounded_resistor_circuit() -> dict:
    """Ungrounded circuit: single resistor with no ground component."""
    return {
        "schema_version": "1.0",
        "circuit_id": "ungrounded",
        "metadata": {"name": "Ungrounded Resistor"},
        "analysis": {"mode": "dc"},
        "components": [
            {
                "id": "R1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 100.0},
                "terminals": _two_terms("R1"),
            },
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j0")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
        ],
    }


@pytest.fixture()
def db_client(tmp_path: Path):
    """Client with an isolated test database to verify persistence invariants."""
    db_file = tmp_path / "test_sim_api.db"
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
        with TestClient(app) as test_client:
            yield test_client, TestingSession
    finally:
        session_module._mutation_engine = old_mutation_engine
        session_module._engine = old_engine
        session_module._SessionLocal = old_session_local


# 1. Valid DC simulation
def test_ad_hoc_dc_simulation_success(db_client) -> None:
    client, _ = db_client
    payload = {
        "circuit": _valid_dc_circuit(10.0),
        "analysis": {"mode": "dc"},
        "engine": "mna",
    }
    response = client.post("/api/v1/circuits/simulate", json=payload)
    assert response.status_code == 200
    data = response.json()

    assert data["status"] == "completed"
    assert data["mode"] == "dc"
    assert data["project_id"] is None
    assert data["revision"] is None
    assert data["run_id"] is not None
    assert data["error"] is None

    result = data["result"]
    assert "node_voltages" in result
    assert "branch_currents" in result
    assert "component_voltages" in result
    assert "component_powers" in result
    assert "connectivity" in result

    # Check 10V divider across two equal 1k resistors: 5V at mid junction
    assert result["component_voltages"]["V1"] == 10.0
    assert pytest.approx(result["component_voltages"]["R1"], 1e-4) == 5.0
    assert pytest.approx(result["component_voltages"]["R2"], 1e-4) == 5.0
    assert pytest.approx(result["branch_currents"]["R1"], 1e-6) == 0.005


# 2. Valid AC single-frequency simulation
def test_ad_hoc_ac_single_frequency_simulation_success(db_client) -> None:
    client, _ = db_client
    payload = {
        "circuit": _valid_ac_circuit(1000.0),
        "analysis": {"mode": "ac", "ac_frequency_hz": 1000.0},
        "engine": "mna",
    }
    response = client.post("/api/v1/circuits/simulate", json=payload)
    assert response.status_code == 200
    data = response.json()

    assert data["status"] == "completed"
    assert data["mode"] == "ac"
    result = data["result"]
    assert result["frequency_hz"] == 1000.0
    assert "node_voltages" in result
    assert "branch_currents" in result

    # Verify phasor output structure (real, imag)
    for node_id, phasor in result["node_voltages"].items():
        assert "real" in phasor
        assert "imag" in phasor
        assert isinstance(phasor["real"], float)
        assert isinstance(phasor["imag"], float)


# 3. Valid transient simulation
def test_ad_hoc_transient_simulation_success(db_client) -> None:
    client, _ = db_client
    payload = {
        "circuit": _valid_transient_circuit(),
        "analysis": {"mode": "transient", "t_stop_s": 0.005, "t_step_s": 0.0001},
        "engine": "mna",
    }
    response = client.post("/api/v1/circuits/simulate", json=payload)
    assert response.status_code == 200
    data = response.json()

    assert data["status"] == "completed"
    assert data["mode"] == "transient"
    result = data["result"]
    assert result["t_stop_s"] == 0.005
    assert result["t_step_s"] == 0.0001
    assert len(result["time_points"]) > 10
    assert result["time_points"][0] == 0.0
    assert pytest.approx(result["time_points"][-1], 1e-6) == 0.005
    assert "node_voltages" in result
    assert "branch_currents" in result


# 4. Invalid circuit returning appropriate HTTP status and diagnostics
def test_ad_hoc_simulation_validation_error(db_client) -> None:
    client, _ = db_client
    payload = {
        "circuit": _shorted_voltage_source_circuit(),
        "analysis": {"mode": "dc"},
        "engine": "mna",
    }
    response = client.post("/api/v1/circuits/simulate", json=payload)
    assert response.status_code == 422
    data = response.json()
    assert "error" in data
    assert data["error"]["code"] == "SIMULATION_VALIDATION_ERROR"
    assert "VOLTAGE_SOURCE_SHORT_CIRCUIT" in data["error"]["message"]


# 5. Missing ground and warning behavior
def test_ad_hoc_simulation_missing_ground_and_warnings(db_client) -> None:
    client, _ = db_client
    circuit = _ungrounded_resistor_circuit()

    # The validate endpoint reports MISSING_GROUND as a warning without failing is_valid
    val_resp = client.post("/api/v1/circuits/validate", json={"circuit": circuit})
    assert val_resp.status_code == 200
    val_data = val_resp.json()
    assert val_data["is_valid"] is True
    diag_codes = [d["code"] for d in val_data["diagnostics"]]
    assert "MISSING_GROUND" in diag_codes

    # When simulated, the ungrounded circuit matrix is singular and returns 422 SINGULAR_CIRCUIT
    sim_resp = client.post(
        "/api/v1/circuits/simulate",
        json={"circuit": circuit, "analysis": {"mode": "dc"}, "engine": "mna"},
    )
    assert sim_resp.status_code == 422
    sim_data = sim_resp.json()
    assert sim_data["error"]["code"] == "SINGULAR_CIRCUIT"
    assert "ground" in sim_data["error"]["suggestion"].lower()


# 6. Singular matrix handling
def test_ad_hoc_simulation_singular_matrix_handling(db_client) -> None:
    client, _ = db_client
    circuit = _ungrounded_resistor_circuit()
    response = client.post(
        "/api/v1/circuits/simulate",
        json={"circuit": circuit, "analysis": {"mode": "dc"}, "engine": "mna"},
    )
    assert response.status_code == 422
    data = response.json()
    assert data["error"]["code"] == "SINGULAR_CIRCUIT"
    assert "singular" in data["error"]["message"].lower()


# 7. Unsupported analysis configuration
def test_ad_hoc_simulation_unsupported_analysis_config(db_client) -> None:
    client, _ = db_client

    # AC analysis without ac_frequency_hz
    bad_ac = client.post(
        "/api/v1/circuits/simulate",
        json={
            "circuit": _valid_dc_circuit(),
            "analysis": {"mode": "ac"},
            "engine": "mna",
        },
    )
    assert bad_ac.status_code == 422
    assert "ac_frequency_hz" in bad_ac.text

    # Transient analysis with t_step > t_stop
    bad_tr = client.post(
        "/api/v1/circuits/simulate",
        json={
            "circuit": _valid_dc_circuit(),
            "analysis": {"mode": "transient", "t_stop_s": 0.001, "t_step_s": 0.002},
            "engine": "mna",
        },
    )
    assert bad_tr.status_code == 422
    assert "t_step_s" in bad_tr.text

    # Unsupported analysis mode
    bad_mode = client.post(
        "/api/v1/circuits/simulate",
        json={
            "circuit": _valid_dc_circuit(),
            "analysis": {"mode": "fourier"},
            "engine": "mna",
        },
    )
    assert bad_mode.status_code == 422


# 8. Unsupported engine handling
def test_ad_hoc_simulation_unsupported_engine_handling(db_client) -> None:
    client, _ = db_client
    response = client.post(
        "/api/v1/circuits/simulate",
        json={
            "circuit": _valid_dc_circuit(),
            "analysis": {"mode": "dc"},
            "engine": "quantum_solver",
        },
    )
    assert response.status_code == 422
    data = response.json()
    assert data["error"]["code"] == "UNSUPPORTED_ENGINE"
    assert "quantum_solver" in data["error"]["message"]


# 9. Missing request fields and malformed payloads
def test_ad_hoc_simulation_missing_fields_and_malformed_payload(db_client) -> None:
    client, _ = db_client

    # Empty payload
    res1 = client.post("/api/v1/circuits/simulate", json={})
    assert res1.status_code == 422

    # Missing analysis
    res2 = client.post("/api/v1/circuits/simulate", json={"circuit": _valid_dc_circuit()})
    assert res2.status_code == 422

    # Missing circuit
    res3 = client.post("/api/v1/circuits/simulate", json={"analysis": {"mode": "dc"}})
    assert res3.status_code == 422

    # Malformed circuit (components not a list)
    malformed = _valid_dc_circuit()
    malformed["components"] = "invalid_string"
    res4 = client.post(
        "/api/v1/circuits/simulate",
        json={"circuit": malformed, "analysis": {"mode": "dc"}},
    )
    assert res4.status_code == 422


# 10. Confirmation that the endpoint does not require workspace authentication
def test_ad_hoc_simulation_no_auth_required(db_client) -> None:
    client, _ = db_client

    # Request without headers succeeds
    response = client.post(
        "/api/v1/circuits/simulate",
        json={
            "circuit": _valid_dc_circuit(),
            "analysis": {"mode": "dc"},
            "engine": "mna",
        },
    )
    assert response.status_code == 200

    # In contrast, project-based simulation without token returns 401
    proj_resp = client.post("/api/v1/projects/proj-123/simulate", json={})
    assert proj_resp.status_code == 401


# 11. Confirmation that no database persistence occurs
def test_ad_hoc_simulation_no_database_persistence(db_client) -> None:
    client, TestingSession = db_client
    session = TestingSession()

    initial_runs = session.query(SimulationRun).count()
    initial_projects = session.query(Project).count()
    initial_revisions = session.query(ProjectRevision).count()
    initial_workspaces = session.query(Workspace).count()

    response = client.post(
        "/api/v1/circuits/simulate",
        json={
            "circuit": _valid_dc_circuit(),
            "analysis": {"mode": "dc"},
            "engine": "mna",
        },
    )
    assert response.status_code == 200

    # Check that database records remain completely untouched
    assert session.query(SimulationRun).count() == initial_runs
    assert session.query(Project).count() == initial_projects
    assert session.query(ProjectRevision).count() == initial_revisions
    assert session.query(Workspace).count() == initial_workspaces
    session.close()


# 12. Confirmation that existing project-scoped simulation behavior remains unchanged
def test_project_scoped_simulation_unchanged(db_client) -> None:
    client, _ = db_client

    # Create workspace and project
    ws = client.post("/api/v1/workspaces", json={"name": "Scope WS"}).json()
    token = ws["workspace_token"]

    proj = client.post(
        "/api/v1/projects",
        headers={"X-Workspace-Token": token},
        json={"name": "Scope Project", "circuit": _valid_dc_circuit(12.0)},
    ).json()
    project_id = proj["id"]

    # Project simulation still requires token, creates DB run, and returns project_id and revision
    sim_resp = client.post(
        f"/api/v1/projects/{project_id}/simulate",
        headers={"X-Workspace-Token": token},
        json={"verify_with_ngspice": False},
    )
    assert sim_resp.status_code == 200
    sim_data = sim_resp.json()

    assert sim_data["status"] == "completed"
    assert sim_data["project_id"] == project_id
    assert sim_data["revision"] == 1
    assert sim_data["result"]["component_voltages"]["V1"] == 12.0

    # Stored run is retrievable via project run API
    run_id = sim_data["run_id"]
    get_run = client.get(
        f"/api/v1/projects/{project_id}/simulations/{run_id}",
        headers={"X-Workspace-Token": token},
    )
    assert get_run.status_code == 200
    assert get_run.json()["run_id"] == run_id
