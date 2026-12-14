"""Real-Time Collaboration Manager for Circuit Builder (Task 16 Phase 1).

ARCHITECTURAL SPECIFICATION AND SINGLE-WORKER LIMITATION:
This module provides the in-memory room management, presence tracking, ephemeral
cursor/selection multiplexing, and WebSocket ticket store for Circuit Builder.
In current single-worker Uvicorn deployments (standard Docker Compose setup),
all active WebSocket sessions and ephemeral state reside in this process memory.

LIMITATION:
This in-memory implementation does not synchronize across multiple independent
backend worker processes or horizontal replicas. If scaled beyond a single worker,
a distributed message broker (such as Redis Pub/Sub, NATS, or PostgreSQL LISTEN/NOTIFY)
and centralized ticket cache must be introduced.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
import hashlib
import logging
import secrets
import time
from typing import Any, Optional

from fastapi import WebSocket

from app.services.operation_service import reap_stale_operations

logger = logging.getLogger("circuit_checker.collaboration")

TICKET_TTL_SECONDS = 30.0
CLIENT_PING_INTERVAL_SECONDS = 15.0
WATCHDOG_TIMEOUT_SECONDS = 35.0
REAPER_INTERVAL_SECONDS = 10.0


class ConnectionState(str, Enum):
    """Explicit connection initialization state machine."""
    REGISTERED_BUFFERING = "REGISTERED_BUFFERING"
    SNAPSHOT_ENQUEUED = "SNAPSHOT_ENQUEUED"
    ACTIVE = "ACTIVE"
    CLOSED = "CLOSED"


@dataclass
class TicketData:
    project_id: str
    session_id: str
    user_id: Optional[str]
    user_name: str
    role: str
    expires_at: float


class TicketStore:
    """In-memory, single-use, SHA-256 hashed ticket store with 30-second TTL."""

    def __init__(self) -> None:
        self._tickets: dict[str, TicketData] = {}

    def create_ticket(
        self,
        project_id: str,
        session_id: str,
        user_id: Optional[str],
        user_name: str,
        role: str,
    ) -> tuple[str, int]:
        self.cleanup_expired()
        raw_ticket = secrets.token_urlsafe(32)
        ticket_hash = hashlib.sha256(raw_ticket.encode("utf-8")).hexdigest()
        expires_at = time.time() + TICKET_TTL_SECONDS
        self._tickets[ticket_hash] = TicketData(
            project_id=project_id,
            session_id=session_id,
            user_id=user_id,
            user_name=user_name,
            role=role,
            expires_at=expires_at,
        )
        return raw_ticket, int(TICKET_TTL_SECONDS)

    def consume_ticket(self, raw_ticket: str, project_id: str) -> Optional[TicketData]:
        self.cleanup_expired()
        ticket_hash = hashlib.sha256(raw_ticket.encode("utf-8")).hexdigest()
        ticket_data = self._tickets.pop(ticket_hash, None)
        if ticket_data is None:
            return None
        if time.time() > ticket_data.expires_at:
            return None
        if ticket_data.project_id != project_id:
            return None
        return ticket_data

    def cleanup_expired(self) -> None:
        now = time.time()
        expired = [h for h, data in self._tickets.items() if now > data.expires_at]
        for h in expired:
            self._tickets.pop(h, None)


class ProjectWebSocketSession:
    """Manages an active WebSocket connection, its lifecycle, and its outbound FIFO queue."""

    def __init__(
        self,
        websocket: WebSocket,
        client_instance_id: str,
        session_id: str,
        user_name: str,
        role: str,
        project_id: str,
    ) -> None:
        self.websocket = websocket
        self.client_instance_id = client_instance_id
        self.session_id = session_id
        self.user_name = user_name
        self.role = role
        self.project_id = project_id

        self.state: ConnectionState = ConnectionState.REGISTERED_BUFFERING
        self.outbound_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self.staging_buffer: list[dict[str, Any]] = []

        self.last_activity: float = time.monotonic()
        self.cursor_position: Optional[dict[str, float]] = None
        self.selected_ids: list[str] = []
        self._sender_task: Optional[asyncio.Task[None]] = None

    def start(self) -> None:
        self._sender_task = asyncio.create_task(self._outbound_sender_loop())

    def enqueue_broadcast(self, event: dict[str, Any]) -> None:
        """Called by room manager when broadcasting peer events to this session."""
        if self.state == ConnectionState.CLOSED:
            return

        if self.state == ConnectionState.REGISTERED_BUFFERING:
            self.staging_buffer.append(event)
        else:
            self.outbound_queue.put_nowait(event)

    def complete_handshake(self, snapshot_payload: dict[str, Any]) -> None:
        """
        Synchronous, atomic transition in the asyncio event loop.
        No 'await' statements exist here, guaranteeing that no other coroutine
        can interleave during this method.
        """
        if self.state != ConnectionState.REGISTERED_BUFFERING:
            return

        # 1. First item into outbound queue is GUARANTEED to be room_snapshot
        self.outbound_queue.put_nowait(snapshot_payload)
        self.state = ConnectionState.SNAPSHOT_ENQUEUED

        # 2. Flush all staged peer events in exact arrival order
        for event in self.staging_buffer:
            self.outbound_queue.put_nowait(event)
        self.staging_buffer.clear()

        # 3. Transition to fully ACTIVE
        self.state = ConnectionState.ACTIVE

    def send_pong(self, client_time: Any = None) -> None:
        """Heartbeat pong responses route through the sole outbound sender."""
        if self.state != ConnectionState.CLOSED:
            self.outbound_queue.put_nowait({
                "type": "pong",
                "client_time": client_time,
                "server_time": time.time(),
            })

    async def _outbound_sender_loop(self) -> None:
        """Sole task authorized to write to websocket.send_json()."""
        try:
            while True:
                msg = await self.outbound_queue.get()
                try:
                    await self.websocket.send_json(msg)
                finally:
                    self.outbound_queue.task_done()
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            logger.debug(
                "WebSocket sender loop terminated for client %s: %s",
                self.client_instance_id,
                exc,
            )
        finally:
            self.state = ConnectionState.CLOSED

    async def close(self, code: int = 1000, reason: str = "") -> None:
        self.state = ConnectionState.CLOSED
        if self._sender_task and not self._sender_task.done():
            self._sender_task.cancel()
            try:
                await self._sender_task
            except asyncio.CancelledError:
                pass
        try:
            await self.websocket.close(code=code, reason=reason)
        except Exception:
            pass


class CollaborationManager:
    """Manages active project collaboration rooms, presence, and heartbeat watchdog."""

    def __init__(self) -> None:
        self.rooms: dict[str, set[ProjectWebSocketSession]] = {}
        self.ticket_store = TicketStore()
        self._reaper_task: Optional[asyncio.Task[None]] = None
        self._lock = asyncio.Lock()

    def ensure_reaper_started(self) -> None:
        if self._reaper_task is None or self._reaper_task.done():
            self._reaper_task = asyncio.create_task(self._reaper_loop())

    async def register_session(self, session: ProjectWebSocketSession) -> None:
        async with self._lock:
            if session.project_id not in self.rooms:
                self.rooms[session.project_id] = set()
            self.rooms[session.project_id].add(session)
        self.ensure_reaper_started()

    async def unregister_session(self, session: ProjectWebSocketSession) -> None:
        broadcast_needed = False
        remaining_in_session = 0

        async with self._lock:
            room = self.rooms.get(session.project_id)
            if room and session in room:
                room.remove(session)
                broadcast_needed = (session.state in (ConnectionState.ACTIVE, ConnectionState.SNAPSHOT_ENQUEUED))
                remaining_in_session = sum(1 for s in room if s.session_id == session.session_id)
                if not room:
                    self.rooms.pop(session.project_id, None)

        await session.close()

        if broadcast_needed:
            # Broadcast presence_leave to other tabs/users in this room
            self.broadcast_to_room(
                session.project_id,
                {
                    "type": "presence_leave",
                    "client_instance_id": session.client_instance_id,
                    "session_id": session.session_id,
                    "remaining_client_count_for_session": remaining_in_session,
                },
                exclude_client_instance_id=session.client_instance_id,
            )

    def broadcast_to_room(
        self,
        project_id: str,
        event: dict[str, Any],
        exclude_client_instance_id: Optional[str] = None,
    ) -> None:
        room = self.rooms.get(project_id)
        if not room:
            return
        for s in list(room):
            if exclude_client_instance_id and s.client_instance_id == exclude_client_instance_id:
                continue
            s.enqueue_broadcast(event)

    def get_presence_list(self, project_id: str) -> list[dict[str, Any]]:
        room = self.rooms.get(project_id)
        if not room:
            return []
        presence: list[dict[str, Any]] = []
        for s in room:
            if s.state in (ConnectionState.ACTIVE, ConnectionState.SNAPSHOT_ENQUEUED, ConnectionState.REGISTERED_BUFFERING):
                presence.append({
                    "client_instance_id": s.client_instance_id,
                    "session_id": s.session_id,
                    "user_name": s.user_name,
                    "role": s.role,
                    "cursor": s.cursor_position,
                    "selected_ids": s.selected_ids,
                })
        return presence

    async def _reaper_loop(self) -> None:
        """Sweeps every 10 seconds. Closes sessions dead for > 35 seconds."""
        try:
            while True:
                await asyncio.sleep(REAPER_INTERVAL_SECONDS)
                now = time.monotonic()
                dead_sessions: list[ProjectWebSocketSession] = []

                async with self._lock:
                    for room in self.rooms.values():
                        for s in room:
                            if now - s.last_activity > WATCHDOG_TIMEOUT_SECONDS:
                                dead_sessions.append(s)

                for dead in dead_sessions:
                    logger.info(
                        "Reaping stale connection: client_instance=%s session=%s project=%s (inactive for >%.1fs)",
                        dead.client_instance_id,
                        dead.session_id,
                        dead.project_id,
                        now - dead.last_activity,
                    )
                    await self.unregister_session(dead)

                try:
                    await asyncio.to_thread(reap_stale_operations)
                except Exception as op_reap_exc:
                    logger.error("Error reaping stale operations: %s", op_reap_exc)
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            logger.error("Error in collaboration reaper loop: %s", exc)

    async def shutdown(self) -> None:
        if self._reaper_task and not self._reaper_task.done():
            self._reaper_task.cancel()
            try:
                await self._reaper_task
            except asyncio.CancelledError:
                pass
        async with self._lock:
            all_sessions = [s for room in self.rooms.values() for s in room]
            self.rooms.clear()
        for s in all_sessions:
            await s.close()


collaboration_manager = CollaborationManager()
