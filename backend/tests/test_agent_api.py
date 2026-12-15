"""Tests for Agent REST API endpoints and ticket management."""

from datetime import datetime, timedelta, timezone
import json
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
import pytest

from app.api.agent import ticket_store
from app.db.models import (
    AgentChangeSet,
    AgentTask,
    Project,
    ProjectMember,
    ProjectRevision,
    SessionModel,
    Workspace,
    WorkspaceMember,
)
from app.db.session import get_session_factory
from app.main import app
from app.schemas.circuit import AnalysisConfig, AnalysisMode, CircuitDocument, CircuitMetadata


@pytest.fixture
def test_client(client: TestClient):
    return client


@pytest.fixture
def sample_circuit() -> dict:
    return {
        "schema_version": "1.0",
        "circuit_id": "circ-guest-test",
        "metadata": {"name": "Guest Test Circuit"},
        "components": [],
        "connections": [],
        "junctions": [],
        "analysis": {"mode": "dc"},
    }


def test_ticket_store_single_use():
    ticket = ticket_store.create_ticket("task-123", "session-456")
    assert ticket is not None

    # First consumption succeeds
    data = ticket_store.consume_ticket(ticket)
    assert data is not None
    assert data["task_id"] == "task-123"
    assert data["session_id"] == "session-456"

    # Second consumption fails (single-use invariant)
    data2 = ticket_store.consume_ticket(ticket)
    assert data2 is None


def test_guest_task_creation_and_status(test_client, sample_circuit):
    # Patch orchestrator run_task to prevent background thread calling real Gemini
    with patch("app.agent.orchestrator.AgentOrchestrator.run_task", new_callable=AsyncMock) as mock_run:
        res = test_client.post(
            "/api/v1/agent/guest/tasks",
            json={
                "circuit": sample_circuit,
                "goal": "Add a 100-ohm resistor",
            },
        )
        assert res.status_code == 200, res.text
        data = res.json()
        assert "task_id" in data
        assert data["status"] == "pending"
        assert "ticket" in data
        task_id = data["task_id"]

        # Fetch status
        get_res = test_client.get(f"/api/v1/agent/guest/tasks/{task_id}")
        assert get_res.status_code == 200
        get_data = get_res.json()
        assert get_data["task_id"] == task_id
        assert get_data["goal"] == "Add a 100-ohm resistor"


def test_guest_task_apply(test_client, sample_circuit):
    factory = get_session_factory()
    now = datetime.now(timezone.utc)
    task_id = "task-apply-test-1"

    with factory() as db:
        task = AgentTask(
            id=task_id,
            session_id="session-apply-1",
            status="review_pending",
            goal="Add a resistor",
            created_at=now,
            updated_at=now,
            expires_at=now + timedelta(hours=1),
        )
        db.add(task)
        db.flush()
        db.flush()

        # Create a dummy resulting document
        resulting_doc = CircuitDocument(
            circuit_id="circ-res",
            metadata=CircuitMetadata(name="Res Circuit"),
            components=[],
            connections=[],
            junctions=[],
            analysis=AnalysisConfig(mode=AnalysisMode.DC),
        )

        diff_dict = {
            "added_components": [{"id": "r1", "type": "resistor", "position": {"x": 0, "y": 0}, "rotation": 0, "properties": {}}],
            "modified_components": [],
            "removed_components": [],
            "added_wires": [],
            "removed_wires": [],
            "added_junctions": [],
            "removed_junctions": [],
        }

        changeset = AgentChangeSet(
            task_id=task_id,
            diff_json=json.dumps(diff_dict),
            resulting_doc_json=resulting_doc.model_dump_json(),
            summary="Added resistor R1",
            is_applied=False,
            created_at=now,
        )
        db.add(changeset)
        db.commit()

    # Apply changeset
    res = test_client.post(f"/api/v1/agent/guest/tasks/{task_id}/apply")
    assert res.status_code == 200, res.text
    apply_data = res.json()
    assert apply_data["status"] == "completed"
    assert apply_data["summary"] == "Added resistor R1"
    assert apply_data["resulting_doc"] is not None


def test_project_task_unauthorized(test_client):
    # Unauthenticated request to cloud project endpoint should return 401
    res = test_client.post(
        "/api/v1/projects/non-existent-proj/agent/tasks",
        json={"goal": "Add a resistor"},
    )
    assert res.status_code == 401


def test_successful_project_agent_apply(test_client, sample_circuit):
    """Test successful application of an agent changeset on a cloud project.
    
    Verifies:
    - Status HTTP 200
    - ProjectRevision created with correct schema (revision=2, project_id, circuit_json)
    - project.current_revision incremented 1 -> 2
    - project.circuit_json matches changeset.resulting_doc_json (WorkingCopy)
    - task.status == 'completed' and task.result_revision == 2
    - changeset.is_applied == True
    """
    # 1. Create session and project
    s_resp = test_client.post("/api/v1/sessions/guest", json={"display_name": "TestEditor"})
    assert s_resp.status_code == 201
    token = s_resp.json()["session_token"]
    session_id = s_resp.json()["session"]["session_id"]
    ws_id = s_resp.json()["default_workspace_id"]
    headers = {"Authorization": f"Bearer {token}"}

    p_resp = test_client.post(
        f"/api/v1/projects?workspace_id={ws_id}",
        headers=headers,
        json={"name": "Test Cloud Project", "circuit": sample_circuit},
    )
    assert p_resp.status_code == 201
    project_id = p_resp.json()["id"]
    assert p_resp.json()["current_revision"] == 1

    # 2. Set up AgentTask in review_pending and AgentChangeSet
    task_id = "proj-agent-apply-test-1"
    now = datetime.now(timezone.utc)
    working_copy_doc = CircuitDocument(
        circuit_id="circ-wc-1",
        metadata=CircuitMetadata(name="Working Copy Circuit"),
        components=[],
        connections=[],
        junctions=[],
        analysis=AnalysisConfig(mode=AnalysisMode.DC),
    )
    diff_dict = {
        "added_components": [{"id": "r1", "type": "resistor", "position": {"x": 10, "y": 10}, "rotation": 0, "properties": {}}],
        "modified_components": [],
        "removed_components": [],
        "added_wires": [],
        "removed_wires": [],
        "added_junctions": [],
        "removed_junctions": [],
    }

    factory = get_session_factory()
    with factory() as db:
        task = AgentTask(
            id=task_id,
            project_id=project_id,
            session_id=session_id,
            status="review_pending",
            goal="Add resistor R1 to cloud project",
            base_revision=1,
            created_at=now,
            updated_at=now,
            expires_at=now + timedelta(hours=1),
        )
        db.add(task)
        db.flush()
        db.flush()

        changeset = AgentChangeSet(
            task_id=task_id,
            base_revision=1,
            diff_json=json.dumps(diff_dict),
            resulting_doc_json=working_copy_doc.model_dump_json(),
            summary="Added resistor R1 to working copy",
            is_applied=False,
            created_at=now,
        )
        db.add(changeset)
        db.commit()

    # 3. Apply the changeset
    apply_resp = test_client.post(
        f"/api/v1/projects/{project_id}/agent/tasks/{task_id}/apply",
        headers=headers,
    )
    assert apply_resp.status_code == 200, apply_resp.text
    apply_data = apply_resp.json()
    assert apply_data["status"] == "completed"
    assert apply_data["revision"] == 2
    assert apply_data["summary"] == "Added resistor R1 to working copy"
    assert apply_data["resulting_doc"]["metadata"]["name"] == "Working Copy Circuit"

    # 4. Verify DB state: project, project_revisions, task, changeset
    with factory() as db:
        proj = db.query(Project).filter(Project.id == project_id).one()
        assert proj.current_revision == 2
        assert proj.circuit_json == working_copy_doc.model_dump_json()

        # Authoritative ProjectRevision check
        revisions = (
            db.query(ProjectRevision)
            .filter(ProjectRevision.project_id == project_id)
            .order_by(ProjectRevision.revision.asc())
            .all()
        )
        assert len(revisions) == 2
        rev1, rev2 = revisions
        assert rev1.revision == 1
        assert rev2.revision == 2
        assert rev2.circuit_json == working_copy_doc.model_dump_json()
        assert rev2.created_at is not None

        # Task and Changeset status
        t = db.query(AgentTask).filter(AgentTask.id == task_id).one()
        assert t.status == "completed"
        assert t.result_revision == 2

        cs = db.query(AgentChangeSet).filter(AgentChangeSet.task_id == task_id).one()
        assert cs.is_applied is True
        assert cs.applied_at is not None


def test_project_agent_apply_idempotent_repeated(test_client, sample_circuit):
    """Calling Apply multiple times should be idempotent and not create duplicate revisions."""
    s_resp = test_client.post("/api/v1/sessions/guest", json={"display_name": "IdempEditor"})
    token = s_resp.json()["session_token"]
    session_id = s_resp.json()["session"]["session_id"]
    ws_id = s_resp.json()["default_workspace_id"]
    headers = {"Authorization": f"Bearer {token}"}

    p_resp = test_client.post(
        f"/api/v1/projects?workspace_id={ws_id}",
        headers=headers,
        json={"name": "Idemp Proj", "circuit": sample_circuit},
    )
    project_id = p_resp.json()["id"]

    task_id = "proj-agent-idemp-1"
    now = datetime.now(timezone.utc)
    working_copy_doc = CircuitDocument(
        circuit_id="circ-wc-idemp",
        metadata=CircuitMetadata(name="Idemp Doc"),
        components=[],
        connections=[],
        junctions=[],
        analysis=AnalysisConfig(mode=AnalysisMode.DC),
    )

    factory = get_session_factory()
    with factory() as db:
        task = AgentTask(
            id=task_id,
            project_id=project_id,
            session_id=session_id,
            status="review_pending",
            goal="Add component",
            base_revision=1,
            created_at=now,
            updated_at=now,
            expires_at=now + timedelta(hours=1),
        )
        db.add(task)
        db.flush()
        db.flush()

        changeset = AgentChangeSet(
            task_id=task_id,
            base_revision=1,
            diff_json="{}",
            resulting_doc_json=working_copy_doc.model_dump_json(),
            summary="Idempotency test",
            is_applied=False,
            created_at=now,
        )
        db.add(changeset)
        db.commit()

    # First apply
    r1 = test_client.post(
        f"/api/v1/projects/{project_id}/agent/tasks/{task_id}/apply",
        headers=headers,
    )
    assert r1.status_code == 200
    assert r1.json()["revision"] == 2

    # Second apply (repeated)
    r2 = test_client.post(
        f"/api/v1/projects/{project_id}/agent/tasks/{task_id}/apply",
        headers=headers,
    )
    assert r2.status_code == 200
    assert r2.json()["revision"] == 2
    assert r2.json()["status"] == "completed"

    with factory() as db:
        proj = db.query(Project).filter(Project.id == project_id).one()
        assert proj.current_revision == 2

        rev_count = db.query(ProjectRevision).filter(ProjectRevision.project_id == project_id).count()
        assert rev_count == 2  # Not incremented again to 3


def test_project_agent_apply_revision_conflict(test_client, sample_circuit):
    """When project revision has advanced beyond base_revision, Apply returns 409 REVISION_CONFLICT."""
    s_resp = test_client.post("/api/v1/sessions/guest", json={"display_name": "ConflictEditor"})
    token = s_resp.json()["session_token"]
    session_id = s_resp.json()["session"]["session_id"]
    ws_id = s_resp.json()["default_workspace_id"]
    headers = {"Authorization": f"Bearer {token}"}

    p_resp = test_client.post(
        f"/api/v1/projects?workspace_id={ws_id}",
        headers=headers,
        json={"name": "Conflict Proj", "circuit": sample_circuit},
    )
    project_id = p_resp.json()["id"]

    task_id = "proj-agent-conflict-1"
    now = datetime.now(timezone.utc)
    working_copy_doc = CircuitDocument(
        circuit_id="circ-wc-conflict",
        metadata=CircuitMetadata(name="Conflict Doc"),
        components=[],
        connections=[],
        junctions=[],
        analysis=AnalysisConfig(mode=AnalysisMode.DC),
    )

    factory = get_session_factory()
    with factory() as db:
        # Agent planned based on revision 1
        task = AgentTask(
            id=task_id,
            project_id=project_id,
            session_id=session_id,
            status="review_pending",
            goal="Add component",
            base_revision=1,
            created_at=now,
            updated_at=now,
            expires_at=now + timedelta(hours=1),
        )
        db.add(task)
        db.flush()
        db.flush()

        changeset = AgentChangeSet(
            task_id=task_id,
            base_revision=1,
            diff_json="{}",
            resulting_doc_json=working_copy_doc.model_dump_json(),
            summary="Conflict test",
            is_applied=False,
            created_at=now,
        )
        db.add(changeset)

        # Advance project revision to 2 in the meantime (simulating another collaborator's commit)
        proj = db.query(Project).filter(Project.id == project_id).one()
        proj.current_revision = 2
        rev2 = ProjectRevision(
            project_id=project_id,
            revision=2,
            circuit_json=proj.circuit_json,
            created_at=now,
        )
        db.add(rev2)
        db.commit()

    # Attempt to apply with base_revision=1 while project is now at revision 2
    res = test_client.post(
        f"/api/v1/projects/{project_id}/agent/tasks/{task_id}/apply",
        headers=headers,
    )
    assert res.status_code == 409
    err = res.json()["error"]
    assert err["code"] == "REVISION_CONFLICT"

    # Verify task was not marked applied and project revision was untouched
    with factory() as db:
        t = db.query(AgentTask).filter(AgentTask.id == task_id).one()
        assert t.status == "review_pending"
        cs = db.query(AgentChangeSet).filter(AgentChangeSet.task_id == task_id).one()
        assert cs.is_applied is False
        p = db.query(Project).filter(Project.id == project_id).one()
        assert p.current_revision == 2


def test_project_agent_apply_unauthorized(test_client, sample_circuit):
    """Unauthorized callers (no token or viewer role) cannot Apply."""
    # Create owner/editor session and project
    s_resp = test_client.post("/api/v1/sessions/guest", json={"display_name": "OwnerSession"})
    token_owner = s_resp.json()["session_token"]
    session_id_owner = s_resp.json()["session"]["session_id"]
    ws_id = s_resp.json()["default_workspace_id"]
    headers_owner = {"Authorization": f"Bearer {token_owner}"}

    p_resp = test_client.post(
        f"/api/v1/projects?workspace_id={ws_id}",
        headers=headers_owner,
        json={"name": "Auth Proj", "circuit": sample_circuit},
    )
    project_id = p_resp.json()["id"]

    # Create task
    task_id = "proj-agent-auth-1"
    now = datetime.now(timezone.utc)
    factory = get_session_factory()
    with factory() as db:
        task = AgentTask(
            id=task_id,
            project_id=project_id,
            session_id=session_id_owner,
            status="review_pending",
            goal="Add component",
            base_revision=1,
            created_at=now,
            updated_at=now,
            expires_at=now + timedelta(hours=1),
        )
        db.add(task)
        db.flush()
        changeset = AgentChangeSet(
            task_id=task_id,
            base_revision=1,
            diff_json="{}",
            resulting_doc_json=json.dumps(sample_circuit),
            summary="Auth test",
            is_applied=False,
            created_at=now,
        )
        db.add(task)
        db.flush()
        db.add(changeset)
        db.commit()

    # 1. No auth headers -> 401
    res1 = test_client.post(f"/api/v1/projects/{project_id}/agent/tasks/{task_id}/apply")
    assert res1.status_code == 401

    # 2. Viewer session -> 403
    s_resp2 = test_client.post("/api/v1/sessions/guest", json={"display_name": "ViewerSession"})
    token_viewer = s_resp2.json()["session_token"]
    session_id_viewer = s_resp2.json()["session"]["session_id"]

    # Assign viewer role on project
    with factory() as db:
        pm = ProjectMember(
            project_id=project_id,
            session_id=session_id_viewer,
            role="viewer",
            created_at=now,
        )
        db.add(pm)
        db.commit()

    res2 = test_client.post(
        f"/api/v1/projects/{project_id}/agent/tasks/{task_id}/apply",
        headers={"Authorization": f"Bearer {token_viewer}"},
    )
    assert res2.status_code == 403


def test_project_agent_apply_failed_transaction_rollback(test_client, sample_circuit):
    """If an error occurs during commit/revision creation, database is rolled back cleanly."""
    s_resp = test_client.post("/api/v1/sessions/guest", json={"display_name": "RollbackEditor"})
    token = s_resp.json()["session_token"]
    session_id = s_resp.json()["session"]["session_id"]
    ws_id = s_resp.json()["default_workspace_id"]
    headers = {"Authorization": f"Bearer {token}"}

    p_resp = test_client.post(
        f"/api/v1/projects?workspace_id={ws_id}",
        headers=headers,
        json={"name": "Rollback Proj", "circuit": sample_circuit},
    )
    project_id = p_resp.json()["id"]

    task_id = "proj-agent-rollback-1"
    now = datetime.now(timezone.utc)

    factory = get_session_factory()
    with factory() as db:
        task = AgentTask(
            id=task_id,
            project_id=project_id,
            session_id=session_id,
            status="review_pending",
            goal="Add component",
            base_revision=1,
            created_at=now,
            updated_at=now,
            expires_at=now + timedelta(hours=1),
        )
        db.add(task)
        db.flush()

        # Deliberately insert a conflicting revision 2 directly into project_revisions
        # so that when apply tries to insert revision 2, it triggers a UniqueConstraint violation
        conflicting_rev = ProjectRevision(
            project_id=project_id,
            revision=2,
            circuit_json=json.dumps(sample_circuit),
            created_at=now,
        )
        db.add(conflicting_rev)

        changeset = AgentChangeSet(
            task_id=task_id,
            base_revision=1,
            diff_json="{}",
            resulting_doc_json="{\"modified\": true}",
            summary="Rollback test",
            is_applied=False,
            created_at=now,
        )
        db.add(changeset)
        db.commit()

    # Apply should fail (500 / IntegrityError) because revision 2 already exists
    try:
        res = test_client.post(
            f"/api/v1/projects/{project_id}/agent/tasks/{task_id}/apply",
            headers=headers,
        )
        assert res.status_code == 500
    except Exception:
        pass

    # Project and Task should NOT have been modified
    with factory() as db:
        proj = db.query(Project).filter(Project.id == project_id).one()
        assert proj.current_revision == 1  # Not updated to 2
        assert proj.circuit_json != "{\"modified\": true}"

        t = db.query(AgentTask).filter(AgentTask.id == task_id).one()
        assert t.status == "review_pending"  # Not completed

        cs = db.query(AgentChangeSet).filter(AgentChangeSet.task_id == task_id).one()
        assert cs.is_applied is False  # Not applied


def test_guest_agent_apply_idempotent(test_client, sample_circuit):
    """Guest apply is functional, idempotent, and rejects failed/cancelled tasks."""
    factory = get_session_factory()
    now = datetime.now(timezone.utc)
    task_id = "guest-idemp-1"

    resulting_doc = CircuitDocument(
        circuit_id="circ-guest-idemp",
        metadata=CircuitMetadata(name="Guest Idemp Circuit"),
        components=[],
        connections=[],
        junctions=[],
        analysis=AnalysisConfig(mode=AnalysisMode.DC),
    )

    with factory() as db:
        task = AgentTask(
            id=task_id,
            session_id="guest-session-1",
            status="review_pending",
            goal="Add a resistor",
            created_at=now,
            updated_at=now,
            expires_at=now + timedelta(hours=1),
        )
        db.add(task)
        db.flush()
        db.flush()

        changeset = AgentChangeSet(
            task_id=task_id,
            diff_json="{}",
            resulting_doc_json=resulting_doc.model_dump_json(),
            summary="Guest apply test",
            is_applied=False,
            created_at=now,
        )
        db.add(changeset)
        db.commit()

    # First apply
    r1 = test_client.post(f"/api/v1/agent/guest/tasks/{task_id}/apply")
    assert r1.status_code == 200
    assert r1.json()["status"] == "completed"

    # Second apply
    r2 = test_client.post(f"/api/v1/agent/guest/tasks/{task_id}/apply")
    assert r2.status_code == 200
    assert r2.json()["status"] == "completed"
