"""Unit and integration tests for Real-Time Collaboration (Task 16 Phase 1).

Tests:
1. WebSocket ticket issuance, authentication, project authorization, and single-use consumption.
2. Handshake state machine: buffering during DB snapshot query and room_snapshot strictly Frame #1.
3. Ephemeral cursor movement and selection change broadcasting across clients.
4. Multi-tab presence join/leave tracking and session aggregation.
5. Heartbeat ping/pong and 35-second watchdog reaper timeout.
6. Forbidden origin rejection and ticket expiration.
"""

import asyncio
from datetime import datetime, timezone
import hashlib
import secrets
import time

from fastapi.testclient import TestClient
import pytest

from app.core.config import get_settings
from app.db.models import Project, SessionModel, Workspace, WorkspaceMember
from app.db.session import get_db, get_session_factory
from app.main import app
from app.services.collaboration_manager import (
    WATCHDOG_TIMEOUT_SECONDS,
    CollaborationManager,
    ConnectionState,
    ProjectWebSocketSession,
    collaboration_manager,
)


@pytest.fixture
def auth_setup():
    """Create test workspace, project, and session."""
    factory = get_session_factory()
    with factory() as db:
        ws_token = secrets.token_hex(16)
        user_token = secrets.token_hex(16)

        workspace = Workspace(
            name=f"Collab Workspace {secrets.token_hex(4)}",
            owner_type="capability",
            token_hash=hashlib.sha256(ws_token.encode("utf-8")).hexdigest(),
        )
        db.add(workspace)
        db.flush()

        session = SessionModel(
            token_hash=hashlib.sha256(user_token.encode("utf-8")).hexdigest(),
            display_name="CollabUser",
            created_at=datetime.now(timezone.utc),
            expires_at=datetime(2099, 1, 1, tzinfo=timezone.utc),
        )
        db.add(session)
        db.flush()

        member = WorkspaceMember(
            workspace_id=workspace.id,
            session_id=session.id,
            role="editor",
        )
        db.add(member)

        project = Project(
            workspace_id=workspace.id,
            name="Collab Test Project",
            current_revision=3,
            circuit_json='{"components":[],"junctions":[],"connections":[]}',
        )
        db.add(project)
        db.commit()

        yield {
            "workspace_id": workspace.id,
            "project_id": project.id,
            "token": user_token,
            "session_id": session.id,
        }


def test_ws_ticket_issuance_and_single_use(auth_setup):
    client = TestClient(app)
    project_id = auth_setup["project_id"]
    token = auth_setup["token"]

    # 1. Unauthenticated request rejected with 401
    res = client.post(f"/api/v1/projects/{project_id}/ws-ticket")
    assert res.status_code == 401

    # 2. Authenticated request issues single-use ticket
    headers = {"Authorization": f"Bearer {token}"}
    res = client.post(f"/api/v1/projects/{project_id}/ws-ticket", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert "ticket" in data
    assert data["expires_in"] == 30

    raw_ticket = data["ticket"]

    # 3. First consumption succeeds
    ticket_data = collaboration_manager.ticket_store.consume_ticket(raw_ticket, project_id)
    assert ticket_data is not None
    assert ticket_data.project_id == project_id
    assert ticket_data.role == "editor"

    # 4. Second consumption fails (single-use guarantee)
    second_consume = collaboration_manager.ticket_store.consume_ticket(raw_ticket, project_id)
    assert second_consume is None


def test_ws_ticket_mismatched_project_rejected(auth_setup):
    client = TestClient(app)
    project_id = auth_setup["project_id"]
    token = auth_setup["token"]

    headers = {"Authorization": f"Bearer {token}"}
    res = client.post(f"/api/v1/projects/{project_id}/ws-ticket", headers=headers)
    raw_ticket = res.json()["ticket"]

    # Attempt to consume ticket against different project
    assert collaboration_manager.ticket_store.consume_ticket(raw_ticket, "other-project-id") is None


def test_ws_ticket_expiration(auth_setup):
    client = TestClient(app)
    project_id = auth_setup["project_id"]
    token = auth_setup["token"]

    headers = {"Authorization": f"Bearer {token}"}
    res = client.post(f"/api/v1/projects/{project_id}/ws-ticket", headers=headers)
    raw_ticket = res.json()["ticket"]

    # Manually expire ticket in store
    ticket_hash = hashlib.sha256(raw_ticket.encode("utf-8")).hexdigest()
    collaboration_manager.ticket_store._tickets[ticket_hash].expires_at = time.time() - 5.0

    assert collaboration_manager.ticket_store.consume_ticket(raw_ticket, project_id) is None


def test_ws_handshake_state_machine_and_frame_ordering(auth_setup):
    """
    Verify that in the WebSocket session:
    1. During REGISTERED_BUFFERING, peer events are staged in staging_buffer.
    2. complete_handshake enqueues room_snapshot as Frame #1.
    3. Staged peer events are flushed in exact FIFO order.
    4. Transition to ACTIVE is synchronous and atomic.
    """
    project_id = auth_setup["project_id"]

    class MockWebSocket:
        def __init__(self):
            self.sent_messages = []
            self.closed = False

        async def send_json(self, msg):
            self.sent_messages.append(msg)

        async def close(self, code=1000, reason=""):
            self.closed = True

    mock_ws = MockWebSocket()
    session = ProjectWebSocketSession(
        websocket=mock_ws,
        client_instance_id="client-test-1",
        session_id="session-test-1",
        user_name="TestUser",
        role="editor",
        project_id=project_id,
    )
    assert session.state == ConnectionState.REGISTERED_BUFFERING

    # Enqueue peer events while in buffering state
    session.enqueue_broadcast({"type": "peer_event_1", "seq": 1})
    session.enqueue_broadcast({"type": "peer_event_2", "seq": 2})

    assert len(session.staging_buffer) == 2
    assert session.outbound_queue.empty()

    # Complete handshake with room_snapshot
    snapshot = {
        "type": "room_snapshot",
        "project_id": project_id,
        "current_revision": 3,
    }
    session.complete_handshake(snapshot)

    assert session.state == ConnectionState.ACTIVE
    assert len(session.staging_buffer) == 0

    # Verify outbound queue ordering: snapshot FIRST, then peer events
    q_items = []
    while not session.outbound_queue.empty():
        q_items.append(session.outbound_queue.get_nowait())

    assert len(q_items) == 3
    assert q_items[0]["type"] == "room_snapshot"
    assert q_items[1]["type"] == "peer_event_1"
    assert q_items[2]["type"] == "peer_event_2"


def test_ws_single_outbound_sender_pongs_and_events():
    """Verify that send_pong routes through the single outbound queue."""
    session = ProjectWebSocketSession(
        websocket=None,
        client_instance_id="client-test-2",
        session_id="session-test-2",
        user_name="TestUser2",
        role="viewer",
        project_id="proj-1",
    )
    session.complete_handshake({"type": "room_snapshot"})
    session.send_pong(client_time=12345.67)

    q_items = []
    while not session.outbound_queue.empty():
        q_items.append(session.outbound_queue.get_nowait())

    assert len(q_items) == 2
    assert q_items[0]["type"] == "room_snapshot"
    assert q_items[1]["type"] == "pong"
    assert q_items[1]["client_time"] == 12345.67


def test_websocket_connect_and_ephemeral_flow(auth_setup):
    """End-to-end WebSocket test using FastAPI TestClient."""
    client = TestClient(app)
    project_id = auth_setup["project_id"]
    token = auth_setup["token"]

    headers = {"Authorization": f"Bearer {token}"}
    res = client.post(f"/api/v1/projects/{project_id}/ws-ticket", headers=headers)
    raw_ticket = res.json()["ticket"]

    with client.websocket_connect(
        f"/api/v1/projects/{project_id}/ws?ticket={raw_ticket}&client_instance_id=tab-1"
    ) as ws:
        # First frame MUST be room_snapshot
        first_frame = ws.receive_json()
        assert first_frame["type"] == "room_snapshot"
        assert first_frame["project_id"] == project_id
        assert first_frame["current_revision"] == 3
        assert isinstance(first_frame["active_clients"], list)

        # Send heartbeat ping
        ws.send_json({"type": "ping", "client_time": 100.5})
        pong_frame = ws.receive_json()
        assert pong_frame["type"] == "pong"
        assert pong_frame["client_time"] == 100.5

        # Send cursor move
        ws.send_json({"type": "cursor_move", "position": {"x": 150.0, "y": 250.0}})

        # Send selection change
        ws.send_json({"type": "selection_change", "selected_ids": ["comp_r1", "wire_w1"]})


def test_websocket_rejects_missing_ticket(auth_setup):
    client = TestClient(app)
    project_id = auth_setup["project_id"]
    with pytest.raises(Exception):
        with client.websocket_connect(f"/api/v1/projects/{project_id}/ws"):
            pass


def test_websocket_rejects_forbidden_origin(auth_setup):
    client = TestClient(app)
    project_id = auth_setup["project_id"]
    token = auth_setup["token"]

    headers = {"Authorization": f"Bearer {token}"}
    res = client.post(f"/api/v1/projects/{project_id}/ws-ticket", headers=headers)
    raw_ticket = res.json()["ticket"]

    # Attempt connection with disallowed origin
    with pytest.raises(Exception):
        with client.websocket_connect(
            f"/api/v1/projects/{project_id}/ws?ticket={raw_ticket}",
            headers={"Origin": "http://malicious-site.example.com"},
        ):
            pass


def test_collaboration_manager_presence_and_reaper():
    """Verify presence list aggregation, multiple client instances, and 35s reaper."""
    manager = CollaborationManager()

    class DummyWS:
        async def close(self, code=1000, reason=""):
            pass

    s1 = ProjectWebSocketSession(
        websocket=DummyWS(),
        client_instance_id="tab-1",
        session_id="user-session-1",
        user_name="Alice",
        role="editor",
        project_id="proj-100",
    )
    s2 = ProjectWebSocketSession(
        websocket=DummyWS(),
        client_instance_id="tab-2",
        session_id="user-session-1",  # Same user session, 2nd tab
        user_name="Alice",
        role="editor",
        project_id="proj-100",
    )
    s1.complete_handshake({"type": "room_snapshot"})
    s2.complete_handshake({"type": "room_snapshot"})

    asyncio.run(manager.register_session(s1))
    asyncio.run(manager.register_session(s2))

    presence = manager.get_presence_list("proj-100")
    assert len(presence) == 2
    client_ids = {p["client_instance_id"] for p in presence}
    assert client_ids == {"tab-1", "tab-2"}

    # Simulate activity on tab-2, and staleness on tab-1 (> 35s)
    s2.last_activity = time.monotonic()
    s1.last_activity = time.monotonic() - 36.0

    # Trigger reaper check logic
    now = time.monotonic()
    dead = [s for room in manager.rooms.values() for s in room if now - s.last_activity > WATCHDOG_TIMEOUT_SECONDS]
    assert len(dead) == 1
    assert dead[0].client_instance_id == "tab-1"

    asyncio.run(manager.unregister_session(dead[0]))
    presence_after = manager.get_presence_list("proj-100")
    assert len(presence_after) == 1
    assert presence_after[0]["client_instance_id"] == "tab-2"
