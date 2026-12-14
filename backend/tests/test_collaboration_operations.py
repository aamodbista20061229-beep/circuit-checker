"""Tests for Task 16 Phase 2 collaboration operations, CAS worker, reconciliation, and undo/redo."""

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from typing import Any
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.canonical_json import canonical_json_dumps, utf16_code_units
from app.db.models import (
    Base,
    OperationRegistry,
    Project,
    ProjectOperation,
    ProjectRevision,
    UserActionHistory,
    Workspace,
)
import app.db.session as session_module
from app.db.session import create_db_engine, create_mutation_engine
from app.schemas.circuit import CircuitDocument
from app.services.cas_worker import (
    ActiveWorkerTracker,
    CancellationToken,
    active_worker_tracker,
    execute_cas_mutation,
)
from app.services.circuit_diff import (
    apply_semantic_diff,
    build_redo_preconditions,
    build_undo_preconditions,
    compute_circuit_semantic_diff,
    evaluate_preconditions,
    invert_semantic_diff,
)
from app.services.operation_service import (
    reap_stale_operations,
    reconcile_operation,
    register_operation,
)


@pytest.fixture()
def db_session(tmp_path: Path):
    db_file = tmp_path / "test_collab_ops.db"
    engine = create_db_engine(f"sqlite:///{db_file}")
    Base.metadata.create_all(bind=engine)
    testing_mutation_engine = create_mutation_engine(f"sqlite:///{db_file}")
    old_mutation_engine = session_module._mutation_engine
    session_module._mutation_engine = testing_mutation_engine

    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = TestingSession()
    try:
        yield session
    finally:
        session.close()
        testing_mutation_engine.dispose()
        engine.dispose()
        session_module._mutation_engine = old_mutation_engine


def _sample_circuit(r1_resistance: float = 1000.0) -> dict[str, Any]:
    return {
        "schema_version": "1.0",
        "circuit_id": "test_circuit",
        "metadata": {"name": "Test Circuit", "description": "Unit test"},
        "components": [
            {
                "id": "r1",
                "type": "resistor",
                "designator": "R1",
                "visual": {"position": {"x": 100, "y": 100}, "rotation": 0},
                "terminals": [
                    {"id": "t1", "order": 1, "name": "1"},
                    {"id": "t2", "order": 2, "name": "2"},
                ],
                "parameters": {"resistance": r1_resistance},
            }
        ],
        "connections": [],
        "junctions": [],
        "analysis": {"mode": "dc"},
    }


def _create_test_project(db: Session, circuit: dict[str, Any]) -> Project:
    workspace = Workspace(
        name="Test Workspace",
        owner_type="capability",
        token_hash="hash_token_test_123",
    )
    db.add(workspace)
    db.flush()

    circuit_json = canonical_json_dumps(circuit)
    proj = Project(
        workspace_id=workspace.id,
        name="Test Collaboration Project",
        current_revision=1,
        circuit_json=circuit_json,
    )
    db.add(proj)
    db.commit()
    return proj


def test_canonical_json_utf16_ordering() -> None:
    data = {
        "b": 1,
        "a": 2,
        "aa": 3,
        "10": 4,
        "2": 5,
    }
    dumped = canonical_json_dumps(data)
    assert dumped == '{"10":4,"2":5,"a":2,"aa":3,"b":1}'


def test_canonical_json_negative_zero_and_floats() -> None:
    assert canonical_json_dumps(-0.0) == "0"
    assert canonical_json_dumps(0.0) == "0"
    assert canonical_json_dumps(100.5) == "100.5"


def test_circuit_semantic_diff_and_inversion() -> None:
    doc1 = _sample_circuit(1000.0)
    doc2 = _sample_circuit(2000.0)

    forward = compute_circuit_semantic_diff(doc1, doc2)
    assert len(forward["components_modified"]) == 1
    assert forward["components_modified"][0]["id"] == "r1"
    assert forward["components_modified"][0]["old"]["parameters"]["resistance"] == 1000.0
    assert forward["components_modified"][0]["new"]["parameters"]["resistance"] == 2000.0

    inverse = invert_semantic_diff(forward)
    assert len(inverse["components_modified"]) == 1
    assert inverse["components_modified"][0]["old"]["parameters"]["resistance"] == 2000.0
    assert inverse["components_modified"][0]["new"]["parameters"]["resistance"] == 1000.0

    restored = apply_semantic_diff(doc2, inverse)
    assert restored["components"][0]["parameters"]["resistance"] == 1000.0


def test_precondition_evaluation() -> None:
    doc_curr = _sample_circuit(2000.0)
    forward = compute_circuit_semantic_diff(_sample_circuit(1000.0), doc_curr)
    preconditions = build_undo_preconditions(forward, doc_curr)

    # Clean check passes
    valid, err = evaluate_preconditions(doc_curr, preconditions)
    assert valid is True
    assert err is None

    # Altered check fails
    doc_altered = _sample_circuit(3000.0)
    valid, err = evaluate_preconditions(doc_altered, preconditions)
    assert valid is False
    assert "parameters have been modified" in (err or "")


def test_cancellation_token() -> None:
    tracker = ActiveWorkerTracker()
    token = tracker.register("op_1")
    assert not token.is_cancelled
    assert tracker.is_active("op_1")

    tracker.cancel("op_1")
    assert token.is_cancelled

    tracker.unregister("op_1")
    assert not tracker.is_active("op_1")


def test_operation_service_idempotency_and_reconciliation(db_session: Session) -> None:
    proj = _create_test_project(db_session, _sample_circuit(1000.0))

    op_id = "test_op_id_123"
    status, rev, err = register_operation(db_session, op_id, proj.id, "client_1", 1)
    assert status == "NEW"

    # Repeated registration returns existing PENDING
    status, rev, err = register_operation(db_session, op_id, proj.id, "client_1", 1)
    assert status == "PENDING"

    # Reconcile when worker never ran -> CLIENT_TOMBSTONE
    rec = reconcile_operation(db_session, proj.id, op_id)
    assert rec["status"] == "REJECTED"
    assert rec["error_code"] == "CLIENT_TOMBSTONE"


def test_dangling_wire_undo_precondition_failure() -> None:
    """Precondition evaluation fails if undo would delete a component with active incident wires."""
    base_doc = _sample_circuit(1000.0)
    # Forward operation: added r2
    doc_with_r2 = json.loads(json.dumps(base_doc))
    r2 = {
        "id": "r2",
        "type": "resistor",
        "designator": "R2",
        "visual": {"position": {"x": 200, "y": 200}, "rotation": 0},
        "terminals": [
            {"id": "r2_t1", "order": 1, "name": "1"},
            {"id": "r2_t2", "order": 2, "name": "2"},
        ],
        "parameters": {"resistance": 500.0},
    }
    doc_with_r2["components"].append(r2)

    forward_diff = compute_circuit_semantic_diff(base_doc, doc_with_r2)

    # Collaborator later added a wire connecting r1:t1 to r2:t1
    current_doc = json.loads(json.dumps(doc_with_r2))
    wire = {
        "id": "w1",
        "from": {"kind": "terminal", "component_id": "r1", "terminal_id": "t1"},
        "to": {"kind": "terminal", "component_id": "r2", "terminal_id": "r2_t1"},
    }
    current_doc["connections"].append(wire)

    # Undo preconditions for removing r2
    preconditions = build_undo_preconditions(forward_diff, current_doc)
    valid, err = evaluate_preconditions(current_doc, preconditions)

    assert valid is False
    assert err is not None
    assert "connected wire" in err.lower() or "dangling" in err.lower() or "r2" in err


def test_clean_undo_with_simultaneously_removed_wire() -> None:
    """If the operation added both component and wire, undo removes both and preconditions succeed."""
    base_doc = _sample_circuit(1000.0)
    doc_with_r2_and_wire = json.loads(json.dumps(base_doc))
    r2 = {
        "id": "r2",
        "type": "resistor",
        "designator": "R2",
        "visual": {"position": {"x": 200, "y": 200}, "rotation": 0},
        "terminals": [
            {"id": "r2_t1", "order": 1, "name": "1"},
            {"id": "r2_t2", "order": 2, "name": "2"},
        ],
        "parameters": {"resistance": 500.0},
    }
    wire = {
        "id": "w_both",
        "from": {"kind": "terminal", "component_id": "r1", "terminal_id": "t1"},
        "to": {"kind": "terminal", "component_id": "r2", "terminal_id": "r2_t1"},
    }
    doc_with_r2_and_wire["components"].append(r2)
    doc_with_r2_and_wire["connections"].append(wire)

    forward_diff = compute_circuit_semantic_diff(base_doc, doc_with_r2_and_wire)
    preconditions = build_undo_preconditions(forward_diff, doc_with_r2_and_wire)

    valid, err = evaluate_preconditions(doc_with_r2_and_wire, preconditions)
    assert valid is True
    assert err is None


def test_tombstone_prevents_late_worker_overwrite(db_session: Session) -> None:
    """A tombstoned operation in operation_registry prevents a late worker from committing."""
    proj = _create_test_project(db_session, _sample_circuit(1000.0))
    op_id = "op_late_worker_tombstone"

    # Step 1: Client timed out and reconciliation wrote a REJECTED tombstone
    reg = OperationRegistry(
        op_id=op_id,
        project_id=proj.id,
        client_id="client_1",
        base_revision=1,
        status="REJECTED",
        error_code="CLIENT_TOMBSTONE",
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
    )
    db_session.add(reg)
    db_session.commit()

    # Step 2: Late worker arrives and tries to execute
    mutated_doc = _sample_circuit(5000.0)
    result = execute_cas_mutation(
        op_id=op_id,
        project_id=proj.id,
        base_revision=1,
        user_id=None,
        client_id="client_1",
        op_type="update_circuit",
        payload=mutated_doc,
    )

    # Worker should see the tombstone under BEGIN IMMEDIATE and abort
    assert result.success is False
    assert result.error_code == "OPERATION_CANCELLED"

    # Verify project revision remained unchanged
    db_session.expire_all()
    reloaded_proj = db_session.get(Project, proj.id)
    assert reloaded_proj.current_revision == 1

    # Verify tombstone was NOT overwritten with COMMITTED
    reloaded_reg = db_session.get(OperationRegistry, op_id)
    assert reloaded_reg.status == "REJECTED"
    assert reloaded_reg.error_code == "CLIENT_TOMBSTONE"


def test_pre_commit_cancellation(db_session: Session) -> None:
    """Pre-commit cancellation token check prevents transaction commit."""
    proj = _create_test_project(db_session, _sample_circuit(1000.0))
    op_id = "op_pre_commit_cancelled"

    # Pre-register token and immediately cancel it
    token = active_worker_tracker.register(op_id)
    token.cancel()

    mutated_doc = _sample_circuit(7000.0)
    result = execute_cas_mutation(
        op_id=op_id,
        project_id=proj.id,
        base_revision=1,
        user_id=None,
        client_id="client_1",
        op_type="update_circuit",
        payload=mutated_doc,
    )

    assert result.success is False
    assert result.error_code == "OPERATION_CANCELLED"

    # Verify project revision was not bumped
    db_session.expire_all()
    reloaded_proj = db_session.get(Project, proj.id)
    assert reloaded_proj.current_revision == 1


def test_schema_validation_failure_before_commit(db_session: Session) -> None:
    """Invalid circuit schema fails validation before CAS commit and rolls back."""
    proj = _create_test_project(db_session, _sample_circuit(1000.0))
    op_id = "op_invalid_schema"

    # Invalid payload: missing circuit_id and components is invalid type
    invalid_circuit = {
        "schema_version": "1.0",
        "components": "not-a-list",
    }

    result = execute_cas_mutation(
        op_id=op_id,
        project_id=proj.id,
        base_revision=1,
        user_id=None,
        client_id="client_1",
        op_type="update_circuit",
        payload=invalid_circuit,
    )

    assert result.success is False
    assert result.error_code == "INVALID_CIRCUIT_SCHEMA"

    db_session.expire_all()
    reloaded_proj = db_session.get(Project, proj.id)
    assert reloaded_proj.current_revision == 1


def test_redo_preconditions_and_execution() -> None:
    """Redo preconditions check valid forward application and clean reapplication."""
    base_doc = _sample_circuit(1000.0)
    modified_doc = _sample_circuit(2000.0)

    forward_diff = compute_circuit_semantic_diff(base_doc, modified_doc)
    redo_preconditions = build_redo_preconditions(forward_diff)

    # Check on base_doc (before the edit): redo should be valid
    valid, err = evaluate_preconditions(base_doc, redo_preconditions)
    assert valid is True
    assert err is None

    # Check on modified_doc (already edited): old resistance does not match 1000
    valid, err = evaluate_preconditions(modified_doc, redo_preconditions)
    assert valid is False
    assert err is not None


def test_redo_preserves_collaborator_edits() -> None:
    """Redo applying a semantic forward diff restores the edit without discarding concurrent collaborator additions."""
    base_doc = _sample_circuit(1000.0)

    # User A modified R1 from 1000 to 2000
    user_a_doc = _sample_circuit(2000.0)
    user_a_forward_diff = compute_circuit_semantic_diff(base_doc, user_a_doc)

    # Collaborator concurrently added R2
    collab_doc = json.loads(json.dumps(base_doc))
    r2 = {
        "id": "r2",
        "type": "resistor",
        "designator": "R2",
        "visual": {"position": {"x": 300, "y": 100}, "rotation": 0},
        "terminals": [
            {"id": "r2_t1", "order": 1, "name": "1"},
            {"id": "r2_t2", "order": 2, "name": "2"},
        ],
        "parameters": {"resistance": 470.0},
    }
    collab_doc["components"].append(r2)

    # Applying User A's redo (forward diff) onto collab_doc
    redone_doc = apply_semantic_diff(collab_doc, user_a_forward_diff)

    # Verify R1 was updated to 2000
    r1 = next(c for c in redone_doc["components"] if c["id"] == "r1")
    assert r1["parameters"]["resistance"] == 2000.0

    # Verify R2 from collaborator was preserved!
    r2_found = next(c for c in redone_doc["components"] if c["id"] == "r2")
    assert r2_found["parameters"]["resistance"] == 470.0


def test_reap_stale_operations_sweep(db_session: Session) -> None:
    """reap_stale_operations marks old PENDING operations as REJECTED with STALE_OPERATION."""
    proj = _create_test_project(db_session, _sample_circuit(1000.0))

    stale_time = datetime.now(timezone.utc) - timedelta(seconds=120)
    stale_op = OperationRegistry(
        op_id="op_stale_1",
        project_id=proj.id,
        client_id="c_stale",
        base_revision=1,
        status="PENDING",
        created_at=stale_time,
        updated_at=stale_time,
    )
    fresh_op = OperationRegistry(
        op_id="op_fresh_2",
        project_id=proj.id,
        client_id="c_fresh",
        base_revision=1,
        status="PENDING",
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
    )
    db_session.add_all([stale_op, fresh_op])
    db_session.commit()

    reaped_count = reap_stale_operations(db_session, stale_threshold_seconds=60)
    assert reaped_count == 1

    db_session.expire_all()
    stale_reloaded = db_session.get(OperationRegistry, "op_stale_1")
    assert stale_reloaded.status == "REJECTED"
    assert stale_reloaded.error_code == "STALE_OPERATION"

    fresh_reloaded = db_session.get(OperationRegistry, "op_fresh_2")
    assert fresh_reloaded.status == "PENDING"


def test_ambiguous_commit_recovery_success(db_session: Session) -> None:
    """Reconciliation discovers committed operation even if OperationRegistry was left in PENDING."""
    proj = _create_test_project(db_session, _sample_circuit(1000.0))
    op_id = "op_ambiguous_committed"

    # Registry still says PENDING (simulating worker crash right before updating registry)
    reg = OperationRegistry(
        op_id=op_id,
        project_id=proj.id,
        client_id="c_ambig",
        base_revision=1,
        status="PENDING",
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
    )
    # But ProjectOperation and revision bump actually committed!
    proj.current_revision = 2
    op_record = ProjectOperation(
        op_id=op_id,
        project_id=proj.id,
        revision=2,
        client_id="c_ambig",
        op_type="update_circuit",
        payload_json=canonical_json_dumps({"components_modified": []}),
    )
    db_session.add_all([reg, op_record])
    db_session.commit()

    rec = reconcile_operation(db_session, proj.id, op_id)
    assert rec["status"] == "COMMITTED"
    assert rec["revision"] == 2

    # And OperationRegistry was repaired to COMMITTED
    db_session.expire_all()
    reg_repaired = db_session.get(OperationRegistry, op_id)
    assert reg_repaired.status == "COMMITTED"
    assert reg_repaired.result_revision == 2
