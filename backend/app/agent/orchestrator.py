"""Autonomous orchestrator for the Circuit Builder AI Agent."""

import asyncio
from dataclasses import dataclass
import json
import logging
import time
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Set
from google.genai import types
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, sessionmaker
from app.db.session import get_session_factory

from app.core.config import get_settings
from app.db.models import AgentChangeSet, AgentEvent, AgentTask, AgentToolCall
from app.schemas.circuit import CircuitDocument
from app.agent.adapter import GeminiAdapter, TaskModelSession, classify_gemini_error
from app.agent.prompts import AGENT_SYSTEM_PROMPT
from app.agent.tools import execute_tool, TOOL_DEFINITIONS
from app.agent.types import ValidateCircuitInput
from app.agent.working_copy import WorkingCopy

logger = logging.getLogger(__name__)


@dataclass
class TaskCheckpoint:
    """In-memory execution checkpoint preserving exact circuit and conversation state for safe resumption."""

    task_id: str
    goal: str
    base_revision: Optional[int]
    working_copy: WorkingCopy
    contents: List[types.Content]
    turn: int
    sequence: int
    task_model_session: TaskModelSession
    created_at: datetime


class TaskHub:
    """Manages active tasks, cancellation signals, checkpoints, and event queues for WebSocket streaming."""

    def __init__(self):
        self._subscribers: Dict[str, Set[asyncio.Queue]] = {}
        self._cancellation_events: Dict[str, asyncio.Event] = {}
        self._checkpoints: Dict[str, TaskCheckpoint] = {}
        self._lock = asyncio.Lock()

    async def register_task(self, task_id: str) -> asyncio.Event:
        async with self._lock:
            cancel_evt = asyncio.Event()
            self._cancellation_events[task_id] = cancel_evt
            if task_id not in self._subscribers:
                self._subscribers[task_id] = set()
            return cancel_evt

    async def unregister_task(self, task_id: str) -> None:
        async with self._lock:
            self._cancellation_events.pop(task_id, None)

    async def cancel_task(self, task_id: str) -> bool:
        async with self._lock:
            evt = self._cancellation_events.get(task_id)
            if evt:
                evt.set()
                return True
            return False

    async def subscribe(self, task_id: str) -> asyncio.Queue:
        async with self._lock:
            q: asyncio.Queue = asyncio.Queue()
            if task_id not in self._subscribers:
                self._subscribers[task_id] = set()
            self._subscribers[task_id].add(q)
            return q

    async def unsubscribe(self, task_id: str, queue: asyncio.Queue) -> None:
        async with self._lock:
            if task_id in self._subscribers:
                self._subscribers[task_id].discard(queue)
                if not self._subscribers[task_id] and task_id not in self._cancellation_events:
                    self._subscribers.pop(task_id, None)

    async def broadcast(self, task_id: str, event_data: Dict[str, Any]) -> None:
        async with self._lock:
            queues = list(self._subscribers.get(task_id, []))
        for q in queues:
            await q.put(event_data)

    def save_checkpoint(self, checkpoint: TaskCheckpoint) -> None:
        """Store task checkpoint for safe resumption."""
        self._checkpoints[checkpoint.task_id] = checkpoint

    def get_checkpoint(self, task_id: str) -> Optional[TaskCheckpoint]:
        """Retrieve task checkpoint if available."""
        return self._checkpoints.get(task_id)

    def pop_checkpoint(self, task_id: str) -> Optional[TaskCheckpoint]:
        """Remove and return task checkpoint."""
        return self._checkpoints.pop(task_id, None)

    def clear_checkpoint(self, task_id: str) -> None:
        """Remove task checkpoint."""
        self._checkpoints.pop(task_id, None)


# Global task hub instance
task_hub = TaskHub()



class AgentOrchestrator:
    """Executes the autonomous Plan -> Execute -> Observe -> Evaluate -> Correct loop."""

    def __init__(
        self,
        session_factory: Optional[sessionmaker[Session]] = None,
        adapter: Optional[GeminiAdapter] = None,
    ):
        self.session_factory = session_factory or get_session_factory()
        self.adapter = adapter or GeminiAdapter(max_transient_retries=1)
        self.settings = get_settings()

    async def _emit_event(
        self,
        session: Session,
        task_id: str,
        sequence: int,
        event_type: str,
        payload: Dict[str, Any],
    ) -> AgentEvent:
        """Persist event to database and broadcast to active subscribers."""
        event = AgentEvent(
            task_id=task_id,
            sequence=sequence,
            event_type=event_type,
            payload_json=json.dumps(payload, default=str),
            created_at=datetime.now(timezone.utc),
        )
        session.add(event)
        session.commit()
        session.refresh(event)

        event_dict = {
            "id": event.id,
            "task_id": event.task_id,
            "sequence": event.sequence,
            "event_type": event.event_type,
            "payload": payload,
            "created_at": event.created_at.isoformat(),
        }
        await task_hub.broadcast(task_id, event_dict)
        return event

    async def run_task(
        self,
        task_id: str,
        initial_doc: CircuitDocument,
        goal: str,
        base_revision: Optional[int] = None,
    ) -> None:
        """Run the autonomous agent loop for a new task."""
        working_copy = WorkingCopy(initial_doc)
        task_model_session = TaskModelSession(
            primary_model=self.adapter.model,
            fallback_model=self.adapter.fallback_model,
        )

        comp_summary = [f"{c.type}({c.id})" for c in working_copy.components]
        prompt_text = (
            f"User goal: {goal}\n\n"
            f"Current circuit status:\n"
            f"- Components ({len(working_copy.components)}): {', '.join(comp_summary) if comp_summary else 'None (Empty circuit)'}\n"
            f"- Wires: {len(working_copy.wires)}\n"
            f"- Junctions: {len(working_copy.junctions)}\n\n"
            f"Plan your approach, execute required tool actions, validate the circuit, simulate if required, "
            f"and provide a concise final summary."
        )
        contents: List[types.Content] = [
            types.Content(role="user", parts=[types.Part.from_text(text=prompt_text)])
        ]

        await self._execute_agent_loop(
            task_id=task_id,
            working_copy=working_copy,
            goal=goal,
            base_revision=base_revision,
            contents=contents,
            task_model_session=task_model_session,
            start_turn=0,
            start_sequence=0,
            is_resumed=False,
        )

    async def resume_task(
        self,
        task_id: str,
        checkpoint: TaskCheckpoint,
    ) -> None:
        """Safely resume a failed task from its checkpoint without repeating completed circuit mutations."""
        logger.info(
            "Resuming task %s from turn %d with preserved circuit state (%d components, %d wires).",
            task_id,
            checkpoint.turn,
            len(checkpoint.working_copy.components),
            len(checkpoint.working_copy.wires),
        )
        await self._execute_agent_loop(
            task_id=task_id,
            working_copy=checkpoint.working_copy,
            goal=checkpoint.goal,
            base_revision=checkpoint.base_revision,
            contents=checkpoint.contents,
            task_model_session=checkpoint.task_model_session,
            start_turn=max(0, checkpoint.turn - 1),
            start_sequence=checkpoint.sequence,
            is_resumed=True,
        )

    async def _execute_agent_loop(
        self,
        task_id: str,
        working_copy: WorkingCopy,
        goal: str,
        base_revision: Optional[int],
        contents: List[types.Content],
        task_model_session: TaskModelSession,
        start_turn: int,
        start_sequence: int,
        is_resumed: bool,
    ) -> None:
        """Execute the agent turn loop, handling cancellation, tool execution, checkpointing, and errors."""
        cancel_evt = await task_hub.register_task(task_id)
        sequence = start_sequence

        with self.session_factory() as session:
            max_seq = session.query(func.max(AgentEvent.sequence)).filter(AgentEvent.task_id == task_id).scalar()
            sequence = max(start_sequence, max_seq or 0)
            try:
                if not is_resumed:
                    session.execute(
                        update(AgentTask)
                        .where(AgentTask.id == task_id)
                        .values(status="planning", updated_at=datetime.now(timezone.utc))
                    )
                    session.commit()

                    sequence += 1
                    await self._emit_event(
                        session=session,
                        task_id=task_id,
                        sequence=sequence,
                        event_type="task_started",
                        payload={"goal": goal, "base_revision": base_revision},
                    )
                else:
                    session.execute(
                        update(AgentTask)
                        .where(AgentTask.id == task_id)
                        .values(
                            status="executing",
                            error_code=None,
                            error_message=None,
                            updated_at=datetime.now(timezone.utc),
                        )
                    )
                    session.commit()

                    sequence += 1
                    await self._emit_event(
                        session=session,
                        task_id=task_id,
                        sequence=sequence,
                        event_type="task_resumed",
                        payload={
                            "step_number": start_turn + 1,
                            "message": f"Resuming execution from step {start_turn + 1} with preserved circuit state.",
                            "active_model": task_model_session.active_model,
                        },
                    )

                max_turns = self.settings.agent_max_turns
                turn = start_turn
                completed_normally = False

                while turn < max_turns:
                    if cancel_evt.is_set():
                        logger.info("Task %s cancelled by user request.", task_id)
                        task_hub.clear_checkpoint(task_id)
                        session.execute(
                            update(AgentTask)
                            .where(AgentTask.id == task_id)
                            .values(status="cancelled", updated_at=datetime.now(timezone.utc))
                        )
                        session.commit()
                        sequence += 1
                        await self._emit_event(
                            session=session,
                            task_id=task_id,
                            sequence=sequence,
                            event_type="task_cancelled",
                            payload={"reason": "Cancelled by user"},
                        )
                        return

                    turn += 1
                    sequence += 1
                    await self._emit_event(
                        session=session,
                        task_id=task_id,
                        sequence=sequence,
                        event_type="step_started",
                        payload={
                            "step_number": turn,
                            "max_steps": max_turns,
                            "active_model": str(task_model_session.active_model) if task_model_session else "",
                        },
                    )

                    # Update status to executing
                    session.execute(
                        update(AgentTask)
                        .where(AgentTask.id == task_id)
                        .values(status="executing", updated_at=datetime.now(timezone.utc))
                    )
                    session.commit()

                    # Call Gemini with task-scoped model tracking
                    try:
                        response = await self.adapter.generate_turn(
                            contents=contents,
                            task_session=task_model_session,
                        )
                    except Exception as e:
                        classified = classify_gemini_error(e)
                        user_msg = classified["user_message"]
                        error_code = classified["error_code"]
                        is_retryable = classified["is_retryable"]

                        logger.error(
                            "Gemini generation failed on turn %d for task %s (active_model=%s): %s",
                            turn,
                            task_id,
                            task_model_session.active_model,
                            e,
                        )

                        sequence += 1
                        await self._emit_event(
                            session=session,
                            task_id=task_id,
                            sequence=sequence,
                            event_type="task_failed",
                            payload={
                                "error": user_msg,
                                "error_code": error_code,
                                "is_retryable": is_retryable,
                                "can_resume": is_retryable,
                                "failed_step": turn,
                            },
                        )

                        # Checkpoint task state for safe resumption if error is retryable
                        if is_retryable:
                            checkpoint = TaskCheckpoint(
                                task_id=task_id,
                                goal=goal,
                                base_revision=base_revision,
                                working_copy=working_copy,
                                contents=contents,
                                turn=turn,
                                sequence=sequence,
                                task_model_session=task_model_session,
                                created_at=datetime.now(timezone.utc),
                            )
                            task_hub.save_checkpoint(checkpoint)
                        else:
                            task_hub.clear_checkpoint(task_id)
                        session.execute(
                            update(AgentTask)
                            .where(AgentTask.id == task_id)
                            .values(
                                status="failed",
                                error_code=error_code,
                                error_message=user_msg,
                                updated_at=datetime.now(timezone.utc),
                            )
                        )
                        session.commit()
                        return

                    # Extract content, text, and function calls from candidate parts
                    # to prevent Google GenAI SDK warning about non-text parts in response.text
                    # and ensure function calls are extracted directly from complete candidate parts.
                    primary_candidate = (
                        response.candidates[0]
                        if (response.candidates and len(response.candidates) > 0)
                        else None
                    )
                    candidate_content = (
                        primary_candidate.content if primary_candidate else None
                    )
                    candidate_parts = (
                        candidate_content.parts
                        if (candidate_content and candidate_content.parts)
                        else []
                    )

                    text_pieces: list[str] = []
                    function_calls: list[Any] = []

                    for part in candidate_parts:
                        text_val = getattr(part, "text", None)
                        is_thought = getattr(part, "thought", False)
                        if isinstance(text_val, str) and text_val and not is_thought:
                            text_pieces.append(text_val)

                        fc = getattr(part, "function_call", None)
                        if fc is not None:
                            function_calls.append(fc)

                    # Robust fallback if parts list is empty or mock doesn't populate candidate parts
                    if not function_calls and getattr(response, "function_calls", None):
                        function_calls = list(response.function_calls or [])

                    response_text: Optional[str] = (
                        "".join(text_pieces).strip() if text_pieces else None
                    )
                    if not response_text and not candidate_parts and getattr(response, "text", None):
                        try:
                            response_text = response.text
                        except Exception:
                            response_text = None

                    # Emit user-facing agent message if text was returned
                    if response_text:
                        sequence += 1
                        await self._emit_event(
                            session=session,
                            task_id=task_id,
                            sequence=sequence,
                            event_type="agent_message",
                            payload={"text": response_text},
                        )

                    if not function_calls:
                        # Agent decided it is finished (no more tool calls)
                        logger.info("Agent concluded work at turn %d for task %s.", turn, task_id)
                        completed_normally = True
                        break

                    # Append model turn with function calls to history
                    if candidate_content:
                        contents.append(candidate_content)

                    # Execute each function call
                    tool_response_parts = []
                    for call in function_calls:
                        if cancel_evt.is_set():
                            break

                        tool_name = call.name
                        raw_args = dict(call.args) if call.args else {}

                        sequence += 1
                        await self._emit_event(
                            session=session,
                            task_id=task_id,
                            sequence=sequence,
                            event_type="tool_called",
                            payload={"tool_name": tool_name, "arguments": raw_args},
                        )

                        t0 = time.perf_counter()
                        tool_status = "success"
                        result_dict: Dict[str, Any] = {}
                        try:
                            result_model = execute_tool(tool_name, working_copy, raw_args)
                            result_dict = result_model.model_dump()
                        except Exception as tool_err:
                            tool_status = "error"
                            result_dict = {"error": str(tool_err)}
                            logger.warning("Tool %s failed: %s", tool_name, tool_err)

                        duration_ms = int((time.perf_counter() - t0) * 1000)

                        # Record tool call in DB
                        tc_record = AgentToolCall(
                            task_id=task_id,
                            sequence=sequence,
                            tool_name=tool_name,
                            arguments_json=json.dumps(raw_args),
                            result_json=json.dumps(result_dict),
                            status=tool_status,
                            duration_ms=duration_ms,
                            created_at=datetime.now(timezone.utc),
                        )
                        session.add(tc_record)

                        sequence += 1
                        await self._emit_event(
                            session=session,
                            task_id=task_id,
                            sequence=sequence,
                            event_type="tool_completed",
                            payload={
                                "tool_name": tool_name,
                                "status": tool_status,
                                "duration_ms": duration_ms,
                                "result": result_dict,
                            },
                        )

                        # Additional targeted event emissions
                        if tool_name == "validate_circuit":
                            sequence += 1
                            await self._emit_event(
                                session=session,
                                task_id=task_id,
                                sequence=sequence,
                                event_type="validation_completed",
                                payload=result_dict,
                            )
                        elif tool_name in ("run_simulation", "inspect_simulation_results"):
                            sequence += 1
                            await self._emit_event(
                                session=session,
                                task_id=task_id,
                                sequence=sequence,
                                event_type="simulation_completed",
                                payload=result_dict,
                            )

                        tool_response_parts.append(
                            types.Part.from_function_response(
                                name=tool_name,
                                response={"result": result_dict},
                                id=getattr(call, "id", None),
                            )
                        )

                    # Feed tool execution responses back into conversation using role='user'
                    # (Google Gemini API requires function results to be sent under role='user', not 'tool')
                    if tool_response_parts:
                        contents.append(types.Content(role="user", parts=tool_response_parts))

                    sequence += 1
                    await self._emit_event(
                        session=session,
                        task_id=task_id,
                        sequence=sequence,
                        event_type="step_completed",
                        payload={"step_number": turn},
                    )

                # Final circuit validation check if changes were made
                val_result = execute_tool("validate_circuit", working_copy, {})
                val_dict = val_result.model_dump()

                # Generate semantic diff and ChangeSet
                diff = working_copy.generate_semantic_diff()
                final_doc = working_copy.to_document()
                summary_text = (
                    f"Agent made {len(diff.added_components)} additions, "
                    f"{len(diff.modified_components)} modifications, and "
                    f"{len(diff.removed_components)} removals."
                )

                changeset = AgentChangeSet(
                    task_id=task_id,
                    base_revision=base_revision,
                    diff_json=diff.model_dump_json(),
                    resulting_doc_json=final_doc.model_dump_json(),
                    summary=summary_text,
                    is_applied=False,
                    created_at=datetime.now(timezone.utc),
                )
                session.add(changeset)

                final_status = "review_pending" if working_copy.is_dirty else "completed"
                session.execute(
                    update(AgentTask)
                    .where(AgentTask.id == task_id)
                    .values(status=final_status, updated_at=datetime.now(timezone.utc))
                )
                session.commit()

                # Clear checkpoint as task completed successfully
                task_hub.clear_checkpoint(task_id)

                sequence += 1
                await self._emit_event(
                    session=session,
                    task_id=task_id,
                    sequence=sequence,
                    event_type="task_completed",
                    payload={
                        "status": final_status,
                        "turns_used": turn,
                        "is_dirty": working_copy.is_dirty,
                        "summary": summary_text,
                        "diff": diff.model_dump(),
                        "validation": val_dict,
                    },
                )
                logger.info("Task %s completed with status '%s'.", task_id, final_status)

            except Exception as outer_err:
                logger.exception("Unexpected error in agent loop for task %s: %s", task_id, outer_err)
                sequence += 1
                try:
                    classified = classify_gemini_error(outer_err)
                    user_msg = classified["user_message"]
                    await self._emit_event(
                        session=session,
                        task_id=task_id,
                        sequence=sequence,
                        event_type="task_failed",
                        payload={"error": user_msg, "error_code": classified["error_code"], "is_retryable": False},
                    )
                    session.execute(
                        update(AgentTask)
                        .where(AgentTask.id == task_id)
                        .values(
                            status="failed",
                            error_code=classified["error_code"],
                            error_message=user_msg,
                            updated_at=datetime.now(timezone.utc),
                        )
                    )
                    session.commit()
                except Exception:
                    pass
            finally:
                await task_hub.unregister_task(task_id)
