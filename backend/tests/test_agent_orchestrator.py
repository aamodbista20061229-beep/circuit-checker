"""Tests for TaskHub and AgentOrchestrator."""

import asyncio
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock
from google.genai import types
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.agent.orchestrator import AgentOrchestrator, TaskHub
from app.db.models import AgentChangeSet, AgentEvent, AgentTask, AgentToolCall, Base
from app.schemas.circuit import AnalysisConfig, AnalysisMode, CircuitDocument, CircuitMetadata


@pytest.fixture
def in_memory_session_factory():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    return sessionmaker(bind=engine)


@pytest.fixture
def simple_circuit() -> CircuitDocument:
    return CircuitDocument(
        circuit_id="circ-test-orch",
        metadata=CircuitMetadata(name="Test Circuit"),
        components=[],
        connections=[],
        junctions=[],
        analysis=AnalysisConfig(mode=AnalysisMode.DC),
    )


def test_task_hub_registration_and_cancellation():
    async def _run():
        hub = TaskHub()
        task_id = "task-hub-test-1"

        cancel_evt = await hub.register_task(task_id)
        assert not cancel_evt.is_set()

        # Subscription
        queue = await hub.subscribe(task_id)
        assert queue.empty()

        # Broadcast
        await hub.broadcast(task_id, {"msg": "hello"})
        assert not queue.empty()
        item = await queue.get()
        assert item["msg"] == "hello"

        # Cancellation
        cancelled = await hub.cancel_task(task_id)
        assert cancelled
        assert cancel_evt.is_set()

        # Unsubscribe and Unregister
        await hub.unsubscribe(task_id, queue)
        await hub.unregister_task(task_id)
        assert await hub.cancel_task(task_id) is False

    asyncio.run(_run())


def test_agent_orchestrator_execution_flow(in_memory_session_factory, simple_circuit):
    async def _run():
        # Setup test task record in DB
        task_id = "task-orch-run-1"
        now = datetime.now(timezone.utc)
        with in_memory_session_factory() as session:
            db_task = AgentTask(
                id=task_id,
                session_id="session-test-orch-1",
                status="pending",
                goal="Add a 1k resistor",
                created_at=now,
                updated_at=now,
                expires_at=now,
            )
            session.add(db_task)
            session.commit()

        # Setup mock Gemini adapter
        mock_adapter = MagicMock()

        # Turn 1: Gemini calls add_component
        part_call_add = types.Part(
            function_call=types.FunctionCall(
                name="add_component",
                args={"type": "resistor", "name": "R1", "x": 100, "y": 100, "parameters": {"resistance": 1000.0}},
            )
        )
        turn_1_resp = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[part_call_add],
                    )
                )
            ]
        )

        # Turn 2: Gemini returns final message
        part_final_text = types.Part(text="Successfully added resistor R1 with 1k resistance.")
        turn_2_resp = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[part_final_text],
                    )
                )
            ]
        )

        mock_adapter.generate_turn = AsyncMock(side_effect=[turn_1_resp, turn_2_resp])

        orchestrator = AgentOrchestrator(
            session_factory=in_memory_session_factory,
            adapter=mock_adapter,
        )

        await orchestrator.run_task(
            task_id=task_id,
            initial_doc=simple_circuit,
            goal="Add a 1k resistor",
        )

        # Verify task state in database
        with in_memory_session_factory() as session:
            task = session.get(AgentTask, task_id)
            assert task is not None
            assert task.status == "review_pending"

            # Check events
            events = session.query(AgentEvent).filter_by(task_id=task_id).order_by(AgentEvent.sequence).all()
            assert len(events) >= 3
            # Check sequence monotonicity
            sequences = [e.sequence for e in events]
            assert sequences == list(range(1, len(events) + 1))

            # Check tool calls
            tool_calls = session.query(AgentToolCall).filter_by(task_id=task_id).all()
            assert len(tool_calls) == 1
            assert tool_calls[0].tool_name == "add_component"

            # Check proposed changeset
            changeset = session.query(AgentChangeSet).filter_by(task_id=task_id).first()
            assert changeset is not None
            assert not changeset.is_applied
            assert "1 additions" in changeset.summary
            import json
            diff_data = json.loads(changeset.diff_json)
            assert len(diff_data["added_components"]) == 1

            # Verify that generate_turn was called with valid roles only
            for call_args in mock_adapter.generate_turn.call_args_list:
                contents_arg = call_args.kwargs.get("contents") or call_args.args[0]
                for c in contents_arg:
                    assert c.role in ("user", "model"), f"Unexpected role '{c.role}' in contents"
                    assert c.role != "tool"

    asyncio.run(_run())


def test_orchestrator_multi_turn_tool_calling_roles_and_order(in_memory_session_factory, simple_circuit):
    """Verify multi-turn tool calling strictly maintains role='user' for function responses."""
    async def _run():
        task_id = "task-multi-turn-test"
        now = datetime.now(timezone.utc)
        with in_memory_session_factory() as session:
            db_task = AgentTask(
                id=task_id,
                session_id="session-multi-1",
                goal="List components and then add R1",
                status="pending",
                created_at=now,
                updated_at=now,
                expires_at=now,
            )
            session.add(db_task)
            session.commit()

        captured_contents_per_turn = []

        # Turn 1: model calls list_components
        resp_turn_1 = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[
                            types.Part(
                                function_call=types.FunctionCall(
                                    name="list_components",
                                    args={},
                                    id="call_turn1_1",
                                )
                            )
                        ],
                    )
                )
            ]
        )

        # Turn 2: model calls add_component
        resp_turn_2 = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[
                            types.Part(
                                function_call=types.FunctionCall(
                                    name="add_component",
                                    args={"type": "resistor", "name": "R1", "x": 50, "y": 50, "parameters": {"resistance": 220.0}},
                                    id="call_turn2_1",
                                )
                            )
                        ],
                    )
                )
            ]
        )

        # Turn 3: model final message
        resp_turn_3 = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[types.Part(text="Done adding R1.")],
                    )
                )
            ]
        )

        async def fake_generate_turn(contents, **kwargs):
            # Record a snapshot of contents passed on each turn
            captured_contents_per_turn.append(list(contents))
            if len(captured_contents_per_turn) == 1:
                return resp_turn_1
            elif len(captured_contents_per_turn) == 2:
                return resp_turn_2
            else:
                return resp_turn_3

        mock_adapter = MagicMock()
        mock_adapter.generate_turn = AsyncMock(side_effect=fake_generate_turn)

        orchestrator = AgentOrchestrator(
            session_factory=in_memory_session_factory,
            adapter=mock_adapter,
        )

        await orchestrator.run_task(
            task_id=task_id,
            initial_doc=simple_circuit,
            goal="List components and then add R1",
        )

        # Exactly 3 generation turns executed
        assert len(captured_contents_per_turn) == 3

        # Verify Turn 1 input: [user]
        t1_contents = captured_contents_per_turn[0]
        assert len(t1_contents) == 1
        assert t1_contents[0].role == "user"

        # Verify Turn 2 input: [user, model (list_components), user (tool response)]
        t2_contents = captured_contents_per_turn[1]
        assert len(t2_contents) == 3
        assert [c.role for c in t2_contents] == ["user", "model", "user"]
        # Ensure role is never 'tool'
        for c in t2_contents:
            assert c.role != "tool"
        # Check function response part in 3rd turn
        fn_resp_part = t2_contents[2].parts[0]
        assert fn_resp_part.function_response is not None
        assert fn_resp_part.function_response.name == "list_components"
        assert fn_resp_part.function_response.id == "call_turn1_1"

        # Verify Turn 3 input: [user, model, user, model (add_component), user (tool response)]
        t3_contents = captured_contents_per_turn[2]
        assert len(t3_contents) == 5
        assert [c.role for c in t3_contents] == ["user", "model", "user", "model", "user"]
        for c in t3_contents:
            assert c.role != "tool"
        fn_resp_part2 = t3_contents[4].parts[0]
        assert fn_resp_part2.function_response is not None
        assert fn_resp_part2.function_response.name == "add_component"
        assert fn_resp_part2.function_response.id == "call_turn2_1"

    asyncio.run(_run())


def test_orchestrator_multiple_function_calls_in_single_turn(in_memory_session_factory, simple_circuit):
    """Verify that multiple function calls in one turn produce a single role='user' Content with matching responses."""
    async def _run():
        task_id = "task-parallel-tools-test"
        now = datetime.now(timezone.utc)
        with in_memory_session_factory() as session:
            db_task = AgentTask(
                id=task_id,
                session_id="session-parallel-1",
                goal="Add R1 and R2 together",
                status="pending",
                created_at=now,
                updated_at=now,
                expires_at=now,
            )
            session.add(db_task)
            session.commit()

        captured_contents_per_turn = []

        # Turn 1: model returns 2 parallel function calls
        resp_turn_1 = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[
                            types.Part(
                                function_call=types.FunctionCall(
                                    name="add_component",
                                    args={"type": "resistor", "name": "R1", "x": 10, "y": 10, "parameters": {"resistance": 100.0}},
                                    id="id_call_r1",
                                )
                            ),
                            types.Part(
                                function_call=types.FunctionCall(
                                    name="add_component",
                                    args={"type": "resistor", "name": "R2", "x": 80, "y": 10, "parameters": {"resistance": 200.0}},
                                    id="id_call_r2",
                                )
                            ),
                        ],
                    )
                )
            ]
        )

        resp_turn_2 = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[types.Part(text="Successfully added both R1 and R2.")],
                    )
                )
            ]
        )

        async def fake_generate_turn(contents, **kwargs):
            captured_contents_per_turn.append(list(contents))
            return resp_turn_1 if len(captured_contents_per_turn) == 1 else resp_turn_2

        mock_adapter = MagicMock()
        mock_adapter.generate_turn = AsyncMock(side_effect=fake_generate_turn)

        orchestrator = AgentOrchestrator(
            session_factory=in_memory_session_factory,
            adapter=mock_adapter,
        )

        await orchestrator.run_task(
            task_id=task_id,
            initial_doc=simple_circuit,
            goal="Add R1 and R2 together",
        )

        assert len(captured_contents_per_turn) == 2
        t2_contents = captured_contents_per_turn[1]
        assert len(t2_contents) == 3
        assert [c.role for c in t2_contents] == ["user", "model", "user"]

        # The tool response message (index 2) must have role='user' and exactly 2 parts
        tool_turn = t2_contents[2]
        assert tool_turn.role == "user"
        assert len(tool_turn.parts) == 2

        # Check part 1
        assert tool_turn.parts[0].function_response.name == "add_component"
        assert tool_turn.parts[0].function_response.id == "id_call_r1"
        assert tool_turn.parts[0].function_response.response["result"]["designator"] == "R1"

        # Check part 2
        assert tool_turn.parts[1].function_response.name == "add_component"
        assert tool_turn.parts[1].function_response.id == "id_call_r2"
        assert tool_turn.parts[1].function_response.response["result"]["designator"] == "R2"

    asyncio.run(_run())


def test_orchestrator_safe_resumption_prevents_duplicate_mutations(in_memory_session_factory, simple_circuit):
    """Verify failed turn creates checkpoint, and resume_task finishes without duplicate tool calls."""
    async def _run():
        from app.agent.orchestrator import task_hub

        task_id = "task-orch-resume-1"
        now = datetime.now(timezone.utc)
        with in_memory_session_factory() as session:
            db_task = AgentTask(
                id=task_id,
                session_id="session-test-resume-1",
                status="pending",
                goal="Add R1 then explain",
                created_at=now,
                updated_at=now,
                expires_at=now,
            )
            session.add(db_task)
            session.commit()

        # Turn 1: Add R1
        part_add = types.Part(
            function_call=types.FunctionCall(
                name="add_component",
                args={"type": "resistor", "name": "R1", "x": 100, "y": 100, "parameters": {"resistance": 1000.0}},
            )
        )
        resp_turn_1 = types.GenerateContentResponse(
            candidates=[types.Candidate(content=types.Content(role="model", parts=[part_add]))]
        )

        # Turn 2: Fails with 503 Service Unavailable
        err_503 = Exception("503 UNAVAILABLE: This model is currently experiencing high demand.")
        setattr(err_503, "code", 503)

        # Turn 2 on Resume: Succeeds with conclusion
        resp_turn_2_resumed = types.GenerateContentResponse(
            candidates=[types.Candidate(content=types.Content(role="model", parts=[types.Part(text="R1 added.")]))]
        )

        call_count = 0

        async def mock_generate_turn(contents, **kwargs):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                return resp_turn_1
            elif call_count == 2:
                raise err_503
            else:
                return resp_turn_2_resumed

        mock_adapter = MagicMock()
        mock_adapter.model = "gemini-3.8-flash"
        mock_adapter.fallback_model = "gemini-3.5-flash-lite"
        mock_adapter.generate_turn = AsyncMock(side_effect=mock_generate_turn)

        orchestrator = AgentOrchestrator(
            session_factory=in_memory_session_factory,
            adapter=mock_adapter,
        )

        # 1. Run task until failure at Turn 2
        await orchestrator.run_task(
            task_id=task_id,
            initial_doc=simple_circuit,
            goal="Add R1 then explain",
        )

        # Verify task failed with structured, user-friendly error and checkpoint was saved
        with in_memory_session_factory() as session:
            task_db = session.query(AgentTask).filter(AgentTask.id == task_id).one()
            assert task_db.status == "failed"
            assert task_db.error_code == "AI_SERVICE_UNAVAILABLE"
            assert "high demand" in task_db.error_message.lower()
            # Verify NO raw stack or raw exception was stored
            assert "traceback" not in task_db.error_message.lower()

        checkpoint = task_hub.get_checkpoint(task_id)
        assert checkpoint is not None
        assert checkpoint.turn == 2
        # Checkpoint working_copy already contains R1 from Turn 1!
        assert len(checkpoint.working_copy.components) == 1
        assert checkpoint.working_copy.components[0].designator == "R1"

        # Verify exactly 1 tool call was recorded in DB so far
        with in_memory_session_factory() as session:
            tool_calls = session.query(AgentToolCall).filter(AgentToolCall.task_id == task_id).all()
            assert len(tool_calls) == 1
            assert tool_calls[0].tool_name == "add_component"

        # 2. Resume task from checkpoint
        await orchestrator.resume_task(
            task_id=task_id,
            checkpoint=checkpoint,
        )

        # Verify task completed normally
        with in_memory_session_factory() as session:
            task_db = session.query(AgentTask).filter(AgentTask.id == task_id).one()
            assert task_db.status == "review_pending"

            # CRUCIAL: Exactly 1 tool call still recorded, NO duplicate R1!
            tool_calls = session.query(AgentToolCall).filter(AgentToolCall.task_id == task_id).all()
            assert len(tool_calls) == 1

            changeset = session.query(AgentChangeSet).filter(AgentChangeSet.task_id == task_id).one()
            doc_after = CircuitDocument.model_validate_json(changeset.resulting_doc_json)
            assert len(doc_after.components) == 1
            assert doc_after.components[0].designator == "R1"

        # Checkpoint should be cleared after completion
        assert task_hub.get_checkpoint(task_id) is None

    asyncio.run(_run())


def test_orchestrator_candidate_parts_with_text_and_topology_tool(in_memory_session_factory, simple_circuit):
    """Verify orchestrator extracts both text and function calls from candidate parts without SDK warnings."""
    import warnings

    async def _run():
        task_id = "task-orch-topology-1"
        now = datetime.now(timezone.utc)
        with in_memory_session_factory() as session:
            db_task = AgentTask(
                id=task_id,
                session_id="session-test-topology-1",
                status="pending",
                goal="Inspect circuit topology",
                created_at=now,
                updated_at=now,
                expires_at=now,
            )
            session.add(db_task)
            session.commit()

        mock_adapter = MagicMock()

        # Turn 1: Gemini returns a text explanation AND a get_circuit_topology function call in parts
        part_text = types.Part(text="I will check the circuit topology first.")
        part_call = types.Part(
            function_call=types.FunctionCall(
                name="get_circuit_topology",
                args={},
            )
        )
        turn_1_resp = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[part_text, part_call],
                    )
                )
            ]
        )

        # Turn 2: Gemini concludes work
        part_final = types.Part(text="Topology analysis complete.")
        turn_2_resp = types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[part_final],
                    )
                )
            ]
        )

        mock_adapter.generate_turn = AsyncMock(side_effect=[turn_1_resp, turn_2_resp])

        orchestrator = AgentOrchestrator(
            session_factory=in_memory_session_factory,
            adapter=mock_adapter,
        )

        # Run task while capturing any warnings
        with warnings.catch_warnings(record=True) as captured_warnings:
            warnings.simplefilter("always")
            await orchestrator.run_task(
                task_id=task_id,
                initial_doc=simple_circuit,
                goal="Inspect circuit topology",
            )

            # Assert no warnings about non-text parts were logged
            non_text_warnings = [
                w for w in captured_warnings
                if "non-text parts" in str(w.message).lower()
            ]
            assert len(non_text_warnings) == 0

        # Verify DB state
        with in_memory_session_factory() as session:
            task = session.get(AgentTask, task_id)
            assert task is not None
            # Read-only task with no circuit modifications completes directly as 'completed'
            assert task.status == "completed"

            # Verify events emitted
            events = session.query(AgentEvent).filter_by(task_id=task_id).order_by(AgentEvent.sequence).all()
            event_types = [e.event_type for e in events]
            assert "agent_message" in event_types
            assert "tool_called" in event_types
            assert "tool_completed" in event_types

            # Verify agent message contains the text part
            msg_events = [e for e in events if e.event_type == "agent_message"]
            assert any("check the circuit topology" in e.payload_json for e in msg_events)

            # Verify tool call was recorded and succeeded
            tool_calls = session.query(AgentToolCall).filter_by(task_id=task_id).all()
            assert len(tool_calls) == 1
            assert tool_calls[0].tool_name == "get_circuit_topology"
            assert tool_calls[0].status == "success"
            import json
            res = json.loads(tool_calls[0].result_json)
            assert res["node_count"] == 0
            assert res["nodes"] == []
            assert res["floating_terminals"] == []

    asyncio.run(_run())



