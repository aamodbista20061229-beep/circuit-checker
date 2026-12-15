"""REST and WebSocket API endpoints for the Circuit Builder AI Agent."""

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
import secrets
import time
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.api.projects import authorize_project_access
from app.core.auth import get_current_session
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.db.models import (
    AgentChangeSet,
    AgentEvent,
    AgentTask,
    Project,
    ProjectRevision,
    SessionModel,
    _new_uuid,
    _utcnow,
)
from app.db.session import get_db, get_session_factory
from app.schemas.circuit import CircuitDocument
from app.schemas.agent import (
    AgentTaskResponse,
    AgentTicketResponse,
    ApplyAgentTaskResponse,
    GuestAgentTaskCreateRequest,
    ProjectAgentTaskCreateRequest,
    RollbackAgentTaskResponse,
)
from app.agent.orchestrator import AgentOrchestrator, task_hub
from app.services.collaboration_manager import collaboration_manager

logger = logging.getLogger("circuit_checker.agent")

agent_router = APIRouter(tags=["agent"])


class AgentTicketStore:
    """Manages short-lived connection tickets for agent WebSocket streaming."""

    def __init__(self, ttl_seconds: int = 60):
        self._ttl = ttl_seconds
        self._tickets: Dict[str, Dict[str, Any]] = {}

    def create_ticket(self, task_id: str, session_id: str) -> str:
        ticket = secrets.token_urlsafe(32)
        self._tickets[ticket] = {
            "task_id": task_id,
            "session_id": session_id,
            "expires_at": time.monotonic() + self._ttl,
        }
        return ticket

    def consume_ticket(self, ticket: str) -> Optional[Dict[str, Any]]:
        data = self._tickets.pop(ticket, None)
        if not data:
            return None
        if time.monotonic() > data["expires_at"]:
            return None
        return data


ticket_store = AgentTicketStore(ttl_seconds=60)


def _get_or_create_session_id(
    authorization: Optional[str] = Header(None),
    x_session_token: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> str:
    """Extract authenticated session ID or return a random anonymous session identifier."""
    try:
        session = get_current_session(
            authorization=authorization,
            x_session_token=x_session_token,
            db=db,
        )
        return session.id
    except Exception:
        return f"guest-{secrets.token_hex(8)}"


# ============================================================================
# GUEST AGENT ENDPOINTS (Ephemeral execution, local IndexedDB circuits)
# ============================================================================

@agent_router.post("/agent/guest/tasks", response_model=AgentTaskResponse)
async def create_guest_agent_task(
    payload: GuestAgentTaskCreateRequest,
    session_id: str = Depends(_get_or_create_session_id),
    db: Session = Depends(get_db),
) -> AgentTaskResponse:
    """Launch an autonomous agent task for a guest user with local schematic state."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=settings.agent_task_ttl_seconds)

    task = AgentTask(
        id=_new_uuid(),
        project_id=None,
        session_id=session_id,
        status="pending",
        goal=payload.goal,
        created_at=now,
        updated_at=now,
        expires_at=expires_at,
    )
    db.add(task)
    db.commit()
    db.refresh(task)

    ticket = ticket_store.create_ticket(task.id, session_id)

    # Launch background agent loop
    orchestrator = AgentOrchestrator(session_factory=get_session_factory())
    asyncio.create_task(
        orchestrator.run_task(
            task_id=task.id,
            initial_doc=payload.circuit,
            goal=payload.goal,
            base_revision=None,
        )
    )

    return AgentTaskResponse(
        task_id=task.id,
        project_id=None,
        status=task.status,
        goal=task.goal,
        base_revision=None,
        ticket=ticket,
        summary=None,
        diff=None,
        error_code=None,
        error_message=None,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


@agent_router.get("/agent/guest/tasks/{task_id}", response_model=AgentTaskResponse)
def get_guest_agent_task(
    task_id: str,
    db: Session = Depends(get_db),
) -> AgentTaskResponse:
    """Fetch status and change set for a guest agent task."""
    task = db.query(AgentTask).filter(AgentTask.id == task_id).one_or_none()
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found")

    changeset = db.query(AgentChangeSet).filter(AgentChangeSet.task_id == task_id).one_or_none()
    diff_data = json.loads(changeset.diff_json) if changeset else None
    summary_text = changeset.summary if changeset else None

    return AgentTaskResponse(
        task_id=task.id,
        project_id=None,
        status=task.status,
        goal=task.goal,
        base_revision=None,
        ticket=None,
        summary=summary_text,
        diff=diff_data,
        error_code=task.error_code,
        error_message=task.error_message,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


@agent_router.post("/agent/guest/tasks/{task_id}/apply", response_model=ApplyAgentTaskResponse)
def apply_guest_agent_task(
    task_id: str,
    db: Session = Depends(get_db),
) -> ApplyAgentTaskResponse:
    """Approve and apply the guest agent changeset, returning the resulting CircuitDocument."""
    task = db.query(AgentTask).filter(AgentTask.id == task_id).one_or_none()
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found")

    changeset = db.query(AgentChangeSet).filter(AgentChangeSet.task_id == task_id).one_or_none()
    if not changeset:
        raise HTTPException(status_code=400, detail="No changeset found for this task")

    if changeset.is_applied:
        # Idempotent response
        resulting_doc = CircuitDocument.model_validate_json(changeset.resulting_doc_json)
        return ApplyAgentTaskResponse(
            task_id=task.id,
            status="completed",
            resulting_doc=resulting_doc,
            revision=None,
            summary=changeset.summary,
        )

    if task.status in ("failed", "cancelled"):
        raise HTTPException(status_code=400, detail=f"Cannot apply task with status '{task.status}'")

    try:
        changeset.is_applied = True
        changeset.applied_at = datetime.now(timezone.utc)
        task.status = "completed"
        task.updated_at = datetime.now(timezone.utc)
        db.commit()
    except Exception:
        db.rollback()
        raise

    resulting_doc = CircuitDocument.model_validate_json(changeset.resulting_doc_json)
    return ApplyAgentTaskResponse(
        task_id=task.id,
        status="completed",
        resulting_doc=resulting_doc,
        revision=None,
        summary=changeset.summary,
    )


@agent_router.post("/agent/guest/tasks/{task_id}/cancel")
async def cancel_guest_agent_task(task_id: str) -> Dict[str, Any]:
    """Request cancellation of an active guest agent task."""
    cancelled = await task_hub.cancel_task(task_id)
    return {"task_id": task_id, "status": "cancelling" if cancelled else "not_running"}


@agent_router.post("/agent/guest/tasks/{task_id}/retry", response_model=AgentTaskResponse)
async def retry_guest_agent_task(
    task_id: str,
    session_id: str = Depends(_get_or_create_session_id),
    db: Session = Depends(get_db),
) -> AgentTaskResponse:
    """Safely resume a failed guest agent task from its execution checkpoint."""
    task = db.query(AgentTask).filter(AgentTask.id == task_id).one_or_none()
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found")
    if task.status != "failed":
        raise HTTPException(status_code=400, detail=f"Cannot retry task with status '{task.status}'")

    checkpoint = task_hub.get_checkpoint(task_id)
    if not checkpoint:
        raise HTTPException(
            status_code=400,
            detail=(
                "Task cannot be safely resumed because its in-memory checkpoint is no longer available. "
                "Please start a new task to continue without duplicating circuit actions."
            ),
        )

    ticket = ticket_store.create_ticket(task.id, session_id)
    task.status = "executing"
    task.error_code = None
    task.error_message = None
    task.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(task)

    orchestrator = AgentOrchestrator(session_factory=get_session_factory())
    asyncio.create_task(orchestrator.resume_task(task_id=task.id, checkpoint=checkpoint))

    return AgentTaskResponse(
        task_id=task.id,
        project_id=None,
        status=task.status,
        goal=task.goal,
        base_revision=None,
        ticket=ticket,
        summary=None,
        diff=None,
        error_code=None,
        error_message=None,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


# ============================================================================
# CLOUD PROJECT AGENT ENDPOINTS (CAS revisions, multi-user collaboration)
# ============================================================================

@agent_router.post("/projects/{project_id}/agent/tasks", response_model=AgentTaskResponse)
async def create_project_agent_task(
    project_id: str,
    payload: ProjectAgentTaskCreateRequest,
    authorization: Optional[str] = Header(None),
    x_session_token: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> AgentTaskResponse:
    """Launch an autonomous agent task on a persistent cloud project."""
    eff_role, project = authorize_project_access(
        project_id=project_id,
        required_role="editor",
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )
    session = get_current_session(
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )

    # Check for active running task on this project
    active_task = (
        db.query(AgentTask)
        .filter(
            AgentTask.project_id == project_id,
            AgentTask.status.in_(["planning", "executing"]),
        )
        .first()
    )
    if active_task:
        raise AppError(
            code="CONCURRENT_AGENT_TASK",
            message="An agent task is already running for this project. Wait for it to finish or cancel it.",
            status_code=409,
        )

    settings = get_settings()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=settings.agent_task_ttl_seconds)

    current_rev = project.current_revision
    circuit_doc = CircuitDocument.model_validate_json(project.circuit_json)

    task = AgentTask(
        id=_new_uuid(),
        project_id=project_id,
        session_id=session.id,
        status="pending",
        goal=payload.goal,
        base_revision=current_rev,
        created_at=now,
        updated_at=now,
        expires_at=expires_at,
    )
    db.add(task)
    db.commit()
    db.refresh(task)

    ticket = ticket_store.create_ticket(task.id, session.id)

    # Launch background agent loop
    orchestrator = AgentOrchestrator(session_factory=get_session_factory())
    asyncio.create_task(
        orchestrator.run_task(
            task_id=task.id,
            initial_doc=circuit_doc,
            goal=payload.goal,
            base_revision=current_rev,
        )
    )

    return AgentTaskResponse(
        task_id=task.id,
        project_id=project_id,
        status=task.status,
        goal=task.goal,
        base_revision=current_rev,
        ticket=ticket,
        summary=None,
        diff=None,
        error_code=None,
        error_message=None,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


@agent_router.get("/projects/{project_id}/agent/tasks/{task_id}", response_model=AgentTaskResponse)
def get_project_agent_task(
    project_id: str,
    task_id: str,
    authorization: Optional[str] = Header(None),
    x_session_token: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> AgentTaskResponse:
    """Fetch status and change set for a cloud project agent task."""
    authorize_project_access(
        project_id=project_id,
        required_role="viewer",
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )

    task = (
        db.query(AgentTask)
        .filter(AgentTask.id == task_id, AgentTask.project_id == project_id)
        .one_or_none()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found")

    changeset = db.query(AgentChangeSet).filter(AgentChangeSet.task_id == task_id).one_or_none()
    diff_data = json.loads(changeset.diff_json) if changeset else None
    summary_text = changeset.summary if changeset else None

    return AgentTaskResponse(
        task_id=task.id,
        project_id=project_id,
        status=task.status,
        goal=task.goal,
        base_revision=task.base_revision,
        ticket=None,
        summary=summary_text,
        diff=diff_data,
        error_code=task.error_code,
        error_message=task.error_message,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


@agent_router.post("/projects/{project_id}/agent/tasks/{task_id}/apply", response_model=ApplyAgentTaskResponse)
def apply_project_agent_task(
    project_id: str,
    task_id: str,
    expected_revision: Optional[int] = Query(None),
    authorization: Optional[str] = Header(None),
    x_session_token: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> ApplyAgentTaskResponse:
    """Atomically commit an approved agent changeset to the cloud project."""
    eff_role, project = authorize_project_access(
        project_id=project_id,
        required_role="editor",
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )
    session = get_current_session(
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )

    task = (
        db.query(AgentTask)
        .filter(AgentTask.id == task_id, AgentTask.project_id == project_id)
        .one_or_none()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found")

    changeset = db.query(AgentChangeSet).filter(AgentChangeSet.task_id == task_id).one_or_none()
    if not changeset:
        raise HTTPException(status_code=400, detail="No changeset found for this task")

    if changeset.is_applied:
        # Idempotent response
        resulting_doc = CircuitDocument.model_validate_json(changeset.resulting_doc_json)
        return ApplyAgentTaskResponse(
            task_id=task.id,
            status="completed",
            resulting_doc=resulting_doc,
            revision=task.result_revision,
            summary=changeset.summary,
        )

    if task.status in ("failed", "cancelled"):
        raise HTTPException(status_code=400, detail=f"Cannot apply task with status '{task.status}'")

    # Optimistic concurrency control: check expected revision / revision divergence
    if expected_revision is not None and expected_revision != project.current_revision:
        raise AppError(
            status_code=409,
            code="REVISION_CONFLICT",
            message=(
                f"Expected revision {expected_revision}, "
                f"but current revision is {project.current_revision}."
            ),
        )
    if changeset.base_revision is not None and changeset.base_revision != project.current_revision:
        logger.warning(
            "Project %s revision advanced from %d to %d since agent started.",
            project_id,
            changeset.base_revision,
            project.current_revision,
        )
        raise AppError(
            status_code=409,
            code="REVISION_CONFLICT",
            message=(
                f"Project revision has advanced from {changeset.base_revision} to "
                f"{project.current_revision} since this agent task was planned. "
                "The changes cannot be applied cleanly."
            ),
        )

    now = datetime.now(timezone.utc)
    new_rev = project.current_revision + 1

    try:
        # Atomically increment revision and save project circuit
        project.current_revision = new_rev
        project.circuit_json = changeset.resulting_doc_json
        project.updated_at = now

        # Create ProjectRevision record using authoritative schema
        rev_record = ProjectRevision(
            id=_new_uuid(),
            project_id=project_id,
            revision=new_rev,
            circuit_json=project.circuit_json,
            created_at=now,
        )
        db.add(rev_record)

        changeset.is_applied = True
        changeset.applied_at = now
        task.result_revision = new_rev
        task.status = "completed"
        task.updated_at = now
        db.commit()
    except Exception:
        db.rollback()
        raise

    # Broadcast revision update to collaboration room
    try:
        collaboration_manager.broadcast_to_room(
            project_id,
            {
                "type": "revision_update",
                "project_id": str(project.id),
                "current_revision": new_rev,
                "revision": new_rev,
                "author_session_id": session.id,
                "summary": changeset.summary,
            },
        )
    except Exception as b_err:
        logger.debug("Failed to broadcast revision update to room: %s", b_err)

    resulting_doc = CircuitDocument.model_validate_json(changeset.resulting_doc_json)
    return ApplyAgentTaskResponse(
        task_id=task.id,
        status="completed",
        resulting_doc=resulting_doc,
        revision=new_rev,
        summary=changeset.summary,
    )


@agent_router.post("/projects/{project_id}/agent/tasks/{task_id}/cancel")
async def cancel_project_agent_task(
    project_id: str,
    task_id: str,
    authorization: Optional[str] = Header(None),
    x_session_token: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Request cancellation of an active project agent task."""
    authorize_project_access(
        project_id=project_id,
        required_role="editor",
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )
    cancelled = await task_hub.cancel_task(task_id)
    return {"task_id": task_id, "status": "cancelling" if cancelled else "not_running"}


@agent_router.post("/projects/{project_id}/agent/tasks/{task_id}/retry", response_model=AgentTaskResponse)
async def retry_project_agent_task(
    project_id: str,
    task_id: str,
    authorization: Optional[str] = Header(None),
    x_session_token: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> AgentTaskResponse:
    """Safely resume a failed project agent task from its execution checkpoint."""
    authorize_project_access(
        project_id=project_id,
        required_role="editor",
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )
    session = get_current_session(
        authorization=authorization,
        x_session_token=x_session_token,
        db=db,
    )

    task = (
        db.query(AgentTask)
        .filter(AgentTask.id == task_id, AgentTask.project_id == project_id)
        .one_or_none()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Agent task not found")
    if task.status != "failed":
        raise HTTPException(status_code=400, detail=f"Cannot retry task with status '{task.status}'")

    checkpoint = task_hub.get_checkpoint(task_id)
    if not checkpoint:
        raise HTTPException(
            status_code=400,
            detail=(
                "Task cannot be safely resumed because its in-memory checkpoint is no longer available. "
                "Please start a new task to continue without duplicating circuit actions."
            ),
        )

    ticket = ticket_store.create_ticket(task.id, session.id)
    task.status = "executing"
    task.error_code = None
    task.error_message = None
    task.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(task)

    orchestrator = AgentOrchestrator(session_factory=get_session_factory())
    asyncio.create_task(orchestrator.resume_task(task_id=task.id, checkpoint=checkpoint))

    return AgentTaskResponse(
        task_id=task.id,
        project_id=project_id,
        status=task.status,
        goal=task.goal,
        base_revision=task.base_revision,
        ticket=ticket,
        summary=None,
        diff=None,
        error_code=None,
        error_message=None,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


# ============================================================================
# WEBSOCKET STREAMING ENDPOINT
# ============================================================================

@agent_router.websocket("/agent/ws")
async def agent_events_ws(
    websocket: WebSocket,
    ticket: Optional[str] = Query(None),
    last_seq: int = Query(0),
) -> None:
    """Stream live agent execution events with monotonic sequence numbers and resume support."""
    raw_ticket = ticket or websocket.query_params.get("ticket")
    if not raw_ticket:
        await websocket.close(code=4001, reason="Missing ticket")
        return

    ticket_data = ticket_store.consume_ticket(raw_ticket)
    if not ticket_data:
        await websocket.close(code=4001, reason="Invalid or expired ticket")
        return

    task_id = ticket_data["task_id"]
    await websocket.accept()

    # Replay past events from DB if last_seq is specified or task already started
    factory = get_session_factory()
    with factory() as db:
        past_events = (
            db.query(AgentEvent)
            .filter(AgentEvent.task_id == task_id, AgentEvent.sequence > last_seq)
            .order_by(AgentEvent.sequence.asc())
            .all()
        )
        for pe in past_events:
            await websocket.send_json({
                "id": pe.id,
                "task_id": pe.task_id,
                "sequence": pe.sequence,
                "event_type": pe.event_type,
                "payload": json.loads(pe.payload_json),
                "created_at": pe.created_at.isoformat(),
            })

    # Subscribe to live events
    q = await task_hub.subscribe(task_id)
    try:
        while True:
            # Wait for event from queue or incoming ping from client
            event_task = asyncio.create_task(q.get())
            recv_task = asyncio.create_task(websocket.receive_json())

            done, pending = await asyncio.wait(
                [event_task, recv_task],
                return_when=asyncio.FIRST_COMPLETED,
            )

            for t in pending:
                t.cancel()

            if recv_task in done:
                try:
                    client_msg = recv_task.result()
                    if client_msg.get("type") == "ping":
                        await websocket.send_json({"type": "pong", "time": time.monotonic()})
                except WebSocketDisconnect:
                    break
                except Exception:
                    pass

            if event_task in done:
                event_data = event_task.result()
                await websocket.send_json(event_data)

                # Terminate stream after terminal events
                if event_data.get("event_type") in ("task_completed", "task_failed", "task_cancelled"):
                    await asyncio.sleep(0.5)
                    break

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("Agent WebSocket client disconnected: %s", exc)
    finally:
        await task_hub.unsubscribe(task_id, q)
