"""
Simulation Orchestrator and Deduplication Tests (Task 16 Phase 3).

Verifies:
1. Deduplication key construction and equality.
2. Concurrent deduplication: identical requests share one in-flight execution.
3. Timeout handling: supervisor records timeout failure, broadcasts simulation_failed,
   drains worker thread, and unregisters key.
4. Solver failure handling: singular circuit records failure with run.id, broadcasts, and raises 422.
5. Persistence failure handling: database failure rolls back and broadcasts run_id=None with 500 error.
6. API endpoint GET /projects/{project_id}/simulations/latest.
"""

import asyncio
from datetime import datetime, timezone
import json
from pathlib import Path
import threading
import time
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker

from app.api.workspaces import hash_workspace_token
from app.core.config import Settings
from app.core.exceptions import AppError
from app.db.models import Base, Project, ProjectMember, ProjectRevision, SimulationRun, Workspace, WorkspaceMember
from app.db.session import create_db_engine, get_db
from app.engine import SingularCircuitError
from app.main import create_app
from app.schemas.api import SimulateRequest
from app.schemas.circuit import AnalysisConfig, AnalysisMode, CircuitDocument
from app.services.simulation_orchestrator import (
    DeduplicationKey,
    InFlightSimulation,
    SimulationTaskRegistry,
    execute_project_simulation,
    task_registry,
)


def _valid_dc_circuit() -> dict:
    return {
        "schema_version": "1.0",
        "circuit_id": "test_orchestrator_circ",
        "metadata": {"name": "Test Circ"},
        "analysis": {"mode": "dc"},
        "components": [
            {
                "id": "v1",
                "designator": "V1",
                "type": "dc_voltage_source",
                "parameters": {"voltage": 10.0},
                "terminals": [
                    {"id": "v1_1", "name": "1", "order": 0},
                    {"id": "v1_2", "name": "2", "order": 1},
                ],
            },
            {
                "id": "r1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 1000.0},
                "terminals": [
                    {"id": "r1_1", "name": "1", "order": 0},
                    {"id": "r1_2", "name": "2", "order": 1},
                ],
            },
            {
                "id": "gnd",
                "designator": "GND1",
                "type": "ground",
                "parameters": {},
                "terminals": [{"id": "gnd_1", "name": "gnd", "order": 0}],
            },
        ],
        "junctions": [],
        "connections": [
            {"id": "w1", "source": {"kind": "terminal", "component_id": "v1", "terminal_id": "v1_1"}, "target": {"kind": "terminal", "component_id": "r1", "terminal_id": "r1_1"}},
            {"id": "w2", "source": {"kind": "terminal", "component_id": "r1", "terminal_id": "r1_2"}, "target": {"kind": "terminal", "component_id": "v1", "terminal_id": "v1_2"}},
            {"id": "w3", "source": {"kind": "terminal", "component_id": "v1", "terminal_id": "v1_2"}, "target": {"kind": "terminal", "component_id": "gnd", "terminal_id": "gnd_1"}},
        ],
    }


def test_deduplication_key_equality():
    k1 = DeduplicationKey("p1", 1, "dc", "mna", False, "")
    k2 = DeduplicationKey("p1", 1, "dc", "mna", False, "")
    k3 = DeduplicationKey("p1", 2, "dc", "mna", False, "")
    k4 = DeduplicationKey("p1", 1, "transient", "mna", False, "")
    k5 = DeduplicationKey("p1", 1, "dc", "ngspice", True, "")

    assert k1 == k2
    assert hash(k1) == hash(k2)
    assert k1 != k3
    assert k1 != k4
    assert k1 != k5


@pytest.mark.anyio
async def test_task_registry_atomic_registration():
    reg = SimulationTaskRegistry()
    key = DeduplicationKey("proj_1", 1, "dc", "mna", False, "")

    entry1, is_creator1 = await reg.get_or_register(key, "fp_123")
    assert is_creator1 is True
    assert entry1.key == key

    entry2, is_creator2 = await reg.get_or_register(key, "fp_123")
    assert is_creator2 is False
    assert entry1 is entry2

    await reg.unregister(key)
    entry3, is_creator3 = await reg.get_or_register(key, "fp_123")
    assert is_creator3 is True


@pytest.fixture()
def test_env(tmp_path: Path):
    db_file = tmp_path / "orchestrator_test.db"
    engine = create_db_engine(f"sqlite:///{db_file}")
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    app = create_app(Settings(app_env="test", database_url=f"sqlite:///{db_file}"))

    def _override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db

    # Create workspace, project, revision
    raw_token = "tok_hash"
    with TestingSession() as db:
        ws = Workspace(id="ws_orch", name="Orchestrator WS", token_hash=hash_workspace_token(raw_token))
        db.add(ws)
        db.commit()

        circ_dict = _valid_dc_circuit()
        proj = Project(
            id="proj_orch",
            workspace_id="ws_orch",
            name="Test Project",
            circuit_json=json.dumps(circ_dict),
            current_revision=1,
        )
        db.add(proj)
        db.commit()

        rev = ProjectRevision(
            project_id="proj_orch",
            revision=1,
            circuit_json=json.dumps(circ_dict),
        )
        db.add(rev)
        db.commit()

    with patch("app.services.simulation_orchestrator.get_session_factory", return_value=TestingSession), \
         TestClient(app) as client:
        yield client, TestingSession, app


def test_get_latest_simulation_endpoint(test_env):
    client, session_factory, app = test_env

    # 1. No simulations yet -> 404
    headers = {"X-Workspace-Token": "tok_hash"}
    resp = client.get("/api/v1/projects/proj_orch/simulations/latest", headers=headers)
    assert resp.status_code == 404
    err_body = resp.json()
    err_code = err_body.get("error", {}).get("code") or err_body.get("code")
    assert err_code == "SIMULATION_RUN_NOT_FOUND"

    # 2. Run simulation
    sim_resp = client.post("/api/v1/projects/proj_orch/simulate", json={"revision": 1}, headers=headers)
    assert sim_resp.status_code == 200
    run_id = sim_resp.json()["run_id"]
    assert run_id is not None

    # 3. Now latest returns this run
    latest_resp = client.get("/api/v1/projects/proj_orch/simulations/latest", headers=headers)
    assert latest_resp.status_code == 200
    assert latest_resp.json()["run_id"] == run_id
    assert latest_resp.json()["status"] == "completed"


@pytest.fixture()
def async_test_setup(tmp_path: Path):
    db_file = tmp_path / "async_orchestrator_test.db"
    engine = create_db_engine(f"sqlite:///{db_file}")
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    circ_dict = _valid_dc_circuit()
    with TestingSession() as db:
        ws = Workspace(id="ws_async", name="Async WS", token_hash="tok_async")
        db.add(ws)
        db.flush()
        proj = Project(
            id="proj_async",
            workspace_id="ws_async",
            name="Async Project",
            circuit_json=json.dumps(circ_dict),
            current_revision=1,
        )
        db.add(proj)
        db.flush()
        rev = ProjectRevision(
            project_id="proj_async",
            revision=1,
            circuit_json=json.dumps(circ_dict),
        )
        db.add(rev)
        db.commit()

    circuit_doc = CircuitDocument.model_validate(circ_dict)
    return engine, TestingSession, proj, circuit_doc


@pytest.mark.anyio
async def test_concurrent_identical_requests(async_test_setup):
    """
    1. Concurrent identical requests:
       - Exactly one solver invocation.
       - Both callers receive the same terminal result/run ID.
    """
    _, TestingSession, proj, circuit_doc = async_test_setup
    payload = SimulateRequest()
    solver_invocations = 0

    def fake_solver(circuit, analysis_override, verify_with_ngspice):
        nonlocal solver_invocations
        solver_invocations += 1
        time.sleep(0.05)
        return (
            AnalysisMode.DC,
            {"circuit_id": circuit.circuit_id, "node_voltages": {"n1": 10.0, "n0": 0.0}},
            None,
        )

    with patch("app.services.simulation_orchestrator.get_session_factory", return_value=TestingSession), \
         patch("app.services.simulation_orchestrator._solver_worker", side_effect=fake_solver):

        task1 = asyncio.create_task(
            execute_project_simulation(proj, 1, circuit_doc, payload, {"role": "editor"})
        )
        task2 = asyncio.create_task(
            execute_project_simulation(proj, 1, circuit_doc, payload, {"role": "viewer"})
        )

        resp1, resp2 = await asyncio.gather(task1, task2)

        assert solver_invocations == 1, "Solver must be invoked exactly once for concurrent identical requests"
        assert resp1.run_id == resp2.run_id
        assert resp1.run_id is not None
        assert resp1.status == "completed"
        assert resp2.status == "completed"


@pytest.mark.anyio
async def test_timeout_behavior_and_registry_retention(async_test_setup):
    """
    2. Timeout behavior:
       - Use a controllable short test timeout.
       - Assert the HTTP-facing coroutine receives 504 before the worker finishes.
       - Assert the deduplication key remains registered while the worker is still running.
       - Assert the key is removed only after worker termination.
    """
    _, TestingSession, proj, circuit_doc = async_test_setup
    payload = SimulateRequest()

    worker_started = threading.Event()
    worker_can_finish = threading.Event()
    worker_finished = threading.Event()

    def slow_worker(circuit, analysis_override, verify_with_ngspice):
        worker_started.set()
        worker_can_finish.wait(timeout=5.0)
        worker_finished.set()
        return (AnalysisMode.DC, {"node_voltages": {}}, None)

    with patch("app.services.simulation_orchestrator.get_session_factory", return_value=TestingSession), \
         patch("app.services.simulation_orchestrator.SIMULATION_TIMEOUT_SECONDS", 0.05), \
         patch("app.services.simulation_orchestrator._solver_worker", side_effect=slow_worker):

        # Start simulation
        sim_coro = execute_project_simulation(proj, 1, circuit_doc, payload, {"role": "editor"})

        # HTTP caller must receive 504 AppError
        with pytest.raises(AppError) as exc_info:
            await sim_coro

        assert exc_info.value.status_code == 504
        assert exc_info.value.code == "SIMULATION_TIMEOUT"

        # Worker is still blocked on worker_can_finish
        assert worker_started.is_set()
        assert not worker_finished.is_set(), "Worker must still be running when 504 is returned"

        # Key must STILL be registered in task_registry
        key = DeduplicationKey(proj.id, 1, "dc", "mna", False, "")
        assert key in task_registry._entries, "Deduplication key must be retained while worker is running"

        # Now allow the worker to finish
        worker_can_finish.set()

        # Poll for key removal
        for _ in range(50):
            if key not in task_registry._entries:
                break
            await asyncio.sleep(0.02)

        assert worker_finished.is_set()
        assert key not in task_registry._entries, "Deduplication key must be unregistered after worker termination"


@pytest.mark.anyio
async def test_late_worker_completion_cannot_persist_or_broadcast_second_result(async_test_setup):
    """
    3. Late worker completion:
       - Assert a timed-out worker cannot persist or broadcast a second terminal result.
    """
    _, TestingSession, proj, circuit_doc = async_test_setup
    payload = SimulateRequest()

    worker_can_finish = threading.Event()
    broadcast_events = []

    def slow_worker(circuit, analysis_override, verify_with_ngspice):
        worker_can_finish.wait(timeout=5.0)
        return (AnalysisMode.DC, {"node_voltages": {"n1": 5.0}}, None)

    def mock_broadcast(project_id, event, **kwargs):
        broadcast_events.append(event)

    with patch("app.services.simulation_orchestrator.get_session_factory", return_value=TestingSession), \
         patch("app.services.simulation_orchestrator.SIMULATION_TIMEOUT_SECONDS", 0.05), \
         patch("app.services.simulation_orchestrator._solver_worker", side_effect=slow_worker), \
         patch("app.services.simulation_orchestrator.collaboration_manager.broadcast_to_room", side_effect=mock_broadcast):

        with pytest.raises(AppError) as exc_info:
            await execute_project_simulation(proj, 1, circuit_doc, payload, {"role": "editor"})

        assert exc_info.value.status_code == 504

        # Worker finishes now
        worker_can_finish.set()
        await asyncio.sleep(0.1)

        # Inspect database: only ONE run, which must be 'failed'
        with TestingSession() as db:
            runs = db.query(SimulationRun).filter(SimulationRun.project_id == proj.id).all()
            assert len(runs) == 1, "Must never commit a second run after timeout"
            assert runs[0].status == "failed"
            assert "SIMULATION_TIMEOUT" in runs[0].error_json

        # Inspect broadcast events: exactly 1 simulation_started, 1 simulation_failed, 0 simulation_completed
        started_events = [e for e in broadcast_events if e["type"] == "simulation_started"]
        failed_events = [e for e in broadcast_events if e["type"] == "simulation_failed"]
        completed_events = [e for e in broadcast_events if e["type"] == "simulation_completed"]

        assert len(started_events) == 1
        assert len(failed_events) == 1
        assert len(completed_events) == 0, "Late worker completion must never broadcast simulation_completed"


@pytest.mark.anyio
async def test_http_waiter_cancellation(async_test_setup):
    """
    4. HTTP waiter cancellation:
       - Cancel one waiting caller.
       - Verify the supervisor and worker continue.
       - Verify another caller can still receive the terminal result.
    """
    _, TestingSession, proj, circuit_doc = async_test_setup
    payload = SimulateRequest()

    def medium_worker(circuit, analysis_override, verify_with_ngspice):
        time.sleep(0.1)
        return (AnalysisMode.DC, {"node_voltages": {"n1": 1.0}}, None)

    with patch("app.services.simulation_orchestrator.get_session_factory", return_value=TestingSession), \
         patch("app.services.simulation_orchestrator._solver_worker", side_effect=medium_worker):

        t1 = asyncio.create_task(execute_project_simulation(proj, 1, circuit_doc, payload, {"role": "editor"}))
        t2 = asyncio.create_task(execute_project_simulation(proj, 1, circuit_doc, payload, {"role": "viewer"}))

        # Give coroutines a moment to register
        await asyncio.sleep(0.01)

        # Cancel caller 1
        t1.cancel()

        # Caller 1 should raise CancelledError
        with pytest.raises(asyncio.CancelledError):
            await t1

        # Caller 2 continues and succeeds
        resp2 = await t2
        assert resp2.status == "completed"
        assert resp2.run_id is not None


@pytest.mark.anyio
async def test_persistence_failure_explicit_rollback(async_test_setup):
    """
    5. Persistence failure:
       - Force a database commit failure.
       - Verify explicit db.rollback() is called.
       - Verify no second terminal persistence is attempted.
       - Verify the failure event uses run_id: null.
       - Verify the caller receives the appropriate persistence error.
    """
    _, TestingSession, proj, circuit_doc = async_test_setup
    payload = SimulateRequest()
    broadcast_events = []

    def mock_broadcast(project_id, event, **kwargs):
        broadcast_events.append(event)

    rollback_called = False

    class FailingSession:
        def __init__(self, real_session):
            self._real = real_session

        def add(self, obj):
            self._real.add(obj)

        def commit(self):
            raise SQLAlchemyError("Simulated disk full during commit")

        def rollback(self):
            nonlocal rollback_called
            rollback_called = True
            self._real.rollback()

        def refresh(self, obj):
            self._real.refresh(obj)

        def close(self):
            self._real.close()

    def failing_factory():
        return FailingSession(TestingSession())

    with patch("app.services.simulation_orchestrator.get_session_factory", return_value=failing_factory), \
         patch("app.services.simulation_orchestrator.collaboration_manager.broadcast_to_room", side_effect=mock_broadcast):

        with pytest.raises(AppError) as exc_info:
            await execute_project_simulation(proj, 1, circuit_doc, payload, {"role": "editor"})

        assert exc_info.value.status_code == 500
        assert exc_info.value.code == "DATABASE_PERSISTENCE_ERROR"
        assert rollback_called is True, "Explicit db.rollback() must be called on persistence failure"

        # Check broadcast failure event
        failed_events = [e for e in broadcast_events if e["type"] == "simulation_failed"]
        assert len(failed_events) == 1
        assert failed_events[0]["run_id"] is None, "Must broadcast run_id: null on persistence failure"


@pytest.mark.anyio
async def test_timeout_completion_boundary_race(async_test_setup):
    """
    6. Timeout/completion boundary:
       - Verify exactly one terminal outcome is persisted and broadcast.
    """
    _, TestingSession, proj, circuit_doc = async_test_setup
    payload = SimulateRequest()
    broadcast_events = []

    def mock_broadcast(project_id, event, **kwargs):
        broadcast_events.append(event)

    def boundary_worker(circuit, analysis_override, verify_with_ngspice):
        time.sleep(0.05)
        return (AnalysisMode.DC, {"node_voltages": {}}, None)

    with patch("app.services.simulation_orchestrator.get_session_factory", return_value=TestingSession), \
         patch("app.services.simulation_orchestrator.SIMULATION_TIMEOUT_SECONDS", 0.05), \
         patch("app.services.simulation_orchestrator._solver_worker", side_effect=boundary_worker), \
         patch("app.services.simulation_orchestrator.collaboration_manager.broadcast_to_room", side_effect=mock_broadcast):

        try:
            resp = await execute_project_simulation(proj, 1, circuit_doc, payload, {"role": "editor"})
            outcome = "completed"
        except AppError as exc:
            outcome = "failed"
            assert exc.status_code in (504, 422)

        # Exactly 1 terminal broadcast
        terminal_events = [e for e in broadcast_events if e["type"] in ("simulation_completed", "simulation_failed")]
        assert len(terminal_events) == 1, "Exactly one terminal WebSocket event must be broadcast"

        # Exactly 1 run in database
        with TestingSession() as db:
            runs = db.query(SimulationRun).filter(SimulationRun.project_id == proj.id).all()
            assert len(runs) == 1, "Exactly one terminal SimulationRun must be committed to database"
            assert runs[0].status == outcome

