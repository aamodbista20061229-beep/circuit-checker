"""
Simulation Orchestrator and Deduplication Registry (Task 16 Phase 3).

Guarantees:
- Deduplication of identical in-flight simulation requests:
  (project_id, target_rev, effective_mode, engine, verify_with_ngspice, analysis_hash).
- Single orchestrator-owned supervisor task per deduplication identity.
- Two distinct lifecycle milestones:
  1. terminal_future: resolves as soon as result or failure is committed to DB.
  2. worker_done_event: signals when underlying thread has physically terminated.
- Hard 30-second timeout returning immediately to HTTP callers while thread drains in background.
- Deduplication key retained until worker_done_event is set (prevents duplicate solver thread launches).
- Strict separation of solver failure vs. database persistence failure:
  - Solver errors persist SimulationRun(status="failed"), commit, broadcast with run.id, raise 422.
  - Persistence errors roll back, broadcast with run_id=None, raise 500 AppError.
- WebSocket lifecycle events broadcast after DB commit:
  - simulation_started
  - simulation_completed
  - simulation_failed
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
import logging
from typing import Any, NamedTuple, Optional
import uuid

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.core.jcs import canonicalize_jcs
from app.db.models import Project, ProjectRevision, SimulationRun
from app.db.session import get_session_factory
from app.engine import SingularCircuitError
from app.schemas.api import SimulateRequest, SimulationResponse
from app.schemas.circuit import AnalysisConfig, AnalysisMode, CircuitDocument
from app.services.circuit_fingerprint import compute_circuit_fingerprint
from app.services.collaboration_manager import collaboration_manager
from app.services.simulation_service import run_simulation

logger = logging.getLogger("circuit_checker.simulation_orchestrator")

SIMULATION_TIMEOUT_SECONDS = 30.0


class DeduplicationKey(NamedTuple):
    project_id: str
    target_rev: int
    effective_mode: str
    engine: str
    verify_with_ngspice: bool
    analysis_hash: str


def _to_simulation_response(run: SimulationRun) -> SimulationResponse:
    return SimulationResponse(
        run_id=run.id,
        project_id=run.project_id,
        revision=run.revision,
        mode=AnalysisMode(run.mode),
        status=run.status,  # type: ignore[arg-type]
        result=json.loads(run.result_json) if run.result_json else None,
        error=json.loads(run.error_json) if run.error_json else None,
        verification=json.loads(run.verification_json) if run.verification_json else None,
        created_at=run.created_at,
    )


def _extract_summary(result_dict: dict[str, Any] | None) -> dict[str, Any]:
    if not result_dict:
        return {}
    summary: dict[str, Any] = {}
    if "node_voltages" in result_dict and isinstance(result_dict["node_voltages"], dict):
        summary["node_count"] = len(result_dict["node_voltages"])
    if "branch_currents" in result_dict and isinstance(result_dict["branch_currents"], dict):
        summary["branch_count"] = len(result_dict["branch_currents"])
    if "time_points" in result_dict and isinstance(result_dict["time_points"], list):
        summary["time_point_count"] = len(result_dict["time_points"])
    return summary


class InFlightSimulation:
    def __init__(self, key: DeduplicationKey, fingerprint: str) -> None:
        self.key = key
        self.fingerprint = fingerprint
        self.terminal_future: asyncio.Future[SimulationResponse] = (
            asyncio.get_running_loop().create_future()
        )
        self.worker_done_event = asyncio.Event()
        self.supervisor_task: Optional[asyncio.Task[None]] = None
        self.worker_task: Optional[asyncio.Task[Any]] = None


class SimulationTaskRegistry:
    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._entries: dict[DeduplicationKey, InFlightSimulation] = {}

    async def get_or_register(
        self,
        key: DeduplicationKey,
        fingerprint: str,
    ) -> tuple[InFlightSimulation, bool]:
        """
        Returns (in_flight, is_creator).
        If is_creator is True, the caller is responsible for starting the supervisor task.
        """
        async with self._lock:
            existing = self._entries.get(key)
            if existing is not None:
                return existing, False
            new_entry = InFlightSimulation(key, fingerprint)
            self._entries[key] = new_entry
            return new_entry, True

    async def unregister(self, key: DeduplicationKey) -> None:
        async with self._lock:
            self._entries.pop(key, None)


task_registry = SimulationTaskRegistry()


def _solver_worker(
    circuit: CircuitDocument,
    analysis_override: Optional[AnalysisConfig],
    verify_with_ngspice: bool,
) -> tuple[AnalysisMode, dict[str, Any], Optional[dict[str, Any]]]:
    """Synchronous CPU-bound solver function executed in worker thread."""
    return run_simulation(
        circuit,
        analysis_override=analysis_override,
        verify_with_ngspice=verify_with_ngspice,
    )


async def _simulation_supervisor(
    in_flight: InFlightSimulation,
    circuit: CircuitDocument,
    analysis_override: Optional[AnalysisConfig],
    verify_with_ngspice: bool,
    started_by: Optional[dict[str, Any]],
) -> None:
    key = in_flight.key
    project_id = key.project_id
    target_rev = key.target_rev
    effective_mode = key.effective_mode
    fingerprint = in_flight.fingerprint
    factory = get_session_factory()

    # 1. Spawn worker thread
    worker_task = asyncio.create_task(
        asyncio.to_thread(
            _solver_worker,
            circuit,
            analysis_override,
            verify_with_ngspice,
        )
    )
    in_flight.worker_task = worker_task

    timed_out = False

    try:
        # 2. Wait up to SIMULATION_TIMEOUT_SECONDS for worker
        done, _ = await asyncio.wait([worker_task], timeout=SIMULATION_TIMEOUT_SECONDS)

        if worker_task not in done:
            # TIMEOUT occurred
            timed_out = True
            now = datetime.now(timezone.utc)
            err_payload = {
                "code": "SIMULATION_TIMEOUT",
                "message": f"Simulation calculation timed out after {SIMULATION_TIMEOUT_SECONDS} seconds.",
            }

            db = factory()
            try:
                run = SimulationRun(
                    project_id=project_id,
                    revision=target_rev,
                    mode=effective_mode,
                    status="failed",
                    result_json=None,
                    error_json=json.dumps(err_payload),
                    verification_json=None,
                    created_at=now,
                )
                db.add(run)
                db.commit()
                db.refresh(run)
                persisted_run_id = run.id
            except SQLAlchemyError as db_exc:
                db.rollback()
                logger.error("DB error persisting timeout for project %s: %s", project_id, db_exc)
                persisted_run_id = None
            finally:
                db.close()

            # Broadcast failure after DB attempt
            collaboration_manager.broadcast_to_room(
                project_id,
                {
                    "type": "simulation_failed",
                    "project_id": project_id,
                    "run_id": persisted_run_id,
                    "circuit_revision": target_rev,
                    "fingerprint": fingerprint,
                    "mode": effective_mode,
                    "error": err_payload,
                    "failed_at": now.isoformat(),
                },
            )

            if not in_flight.terminal_future.done():
                in_flight.terminal_future.set_exception(
                    AppError(
                        status_code=504,
                        code="SIMULATION_TIMEOUT",
                        message=err_payload["message"],
                    )
                )

        else:
            # Worker completed within timeout
            now = datetime.now(timezone.utc)
            worker_exc = worker_task.exception()

            if worker_exc is not None:
                # Solver error (SingularCircuitError, ValueError, or general Exception)
                if isinstance(worker_exc, SingularCircuitError):
                    err_code = "SINGULAR_CIRCUIT"
                    err_msg = f"Circuit matrix is singular: {worker_exc}"
                    suggestion = "Ensure the circuit has a ground reference component (GND) and no floating subcircuits or nodes."
                elif isinstance(worker_exc, ValueError):
                    err_code = "SIMULATION_VALIDATION_ERROR"
                    err_msg = str(worker_exc)
                    suggestion = "Verify that the circuit topology, connections, and analysis parameters are valid."
                else:
                    err_code = "SOLVER_ERROR"
                    err_msg = f"Simulation solver failed: {worker_exc}"
                    suggestion = "Check component values and analysis settings for extreme or non-convergent conditions."

                err_payload = {"code": err_code, "message": err_msg}

                persisted_run_id = None
                db_failed = False
                db = factory()
                try:
                    run = SimulationRun(
                        project_id=project_id,
                        revision=target_rev,
                        mode=effective_mode,
                        status="failed",
                        result_json=None,
                        error_json=json.dumps(err_payload),
                        verification_json=None,
                        created_at=now,
                    )
                    db.add(run)
                    db.commit()
                    db.refresh(run)
                    persisted_run_id = run.id
                except SQLAlchemyError as db_exc:
                    db.rollback()
                    db_failed = True
                    logger.error("DB error persisting solver error for project %s: %s", project_id, db_exc)
                finally:
                    db.close()

                if db_failed:
                    collaboration_manager.broadcast_to_room(
                        project_id,
                        {
                            "type": "simulation_failed",
                            "project_id": project_id,
                            "run_id": None,
                            "circuit_revision": target_rev,
                            "fingerprint": fingerprint,
                            "mode": effective_mode,
                            "error": {"code": "DATABASE_PERSISTENCE_ERROR", "message": "Failed to persist simulation failure."},
                            "failed_at": now.isoformat(),
                        },
                    )
                    if not in_flight.terminal_future.done():
                        in_flight.terminal_future.set_exception(
                            AppError(
                                status_code=500,
                                code="DATABASE_PERSISTENCE_ERROR",
                                message="Failed to record simulation failure in database.",
                            )
                        )
                else:
                    collaboration_manager.broadcast_to_room(
                        project_id,
                        {
                            "type": "simulation_failed",
                            "project_id": project_id,
                            "run_id": persisted_run_id,
                            "circuit_revision": target_rev,
                            "fingerprint": fingerprint,
                            "mode": effective_mode,
                            "error": err_payload,
                            "failed_at": now.isoformat(),
                        },
                    )
                    if not in_flight.terminal_future.done():
                        in_flight.terminal_future.set_exception(
                            AppError(
                                status_code=422,
                                code=err_code,
                                message=f"{err_msg} (run_id={persisted_run_id})",
                                suggestion=suggestion,
                            )
                        )

            else:
                # Worker succeeded
                mode, result_dict, ver_dict = worker_task.result()
                summary = _extract_summary(result_dict)

                db_failed = False
                persisted_response: Optional[SimulationResponse] = None
                db = factory()
                try:
                    run = SimulationRun(
                        project_id=project_id,
                        revision=target_rev,
                        mode=mode.value,
                        status="completed",
                        result_json=json.dumps(result_dict),
                        error_json=None,
                        verification_json=json.dumps(ver_dict) if ver_dict is not None else None,
                        created_at=now,
                    )
                    db.add(run)
                    db.commit()
                    db.refresh(run)
                    persisted_response = _to_simulation_response(run)
                    persisted_run_id = run.id
                except SQLAlchemyError as db_exc:
                    db.rollback()
                    db_failed = True
                    logger.error("DB error persisting simulation run for project %s: %s", project_id, db_exc)
                finally:
                    db.close()

                if db_failed:
                    collaboration_manager.broadcast_to_room(
                        project_id,
                        {
                            "type": "simulation_failed",
                            "project_id": project_id,
                            "run_id": None,
                            "circuit_revision": target_rev,
                            "fingerprint": fingerprint,
                            "mode": mode.value,
                            "error": {"code": "DATABASE_PERSISTENCE_ERROR", "message": "Failed to persist simulation result."},
                            "failed_at": now.isoformat(),
                        },
                    )
                    if not in_flight.terminal_future.done():
                        in_flight.terminal_future.set_exception(
                            AppError(
                                status_code=500,
                                code="DATABASE_PERSISTENCE_ERROR",
                                message="Database error while saving simulation run.",
                            )
                        )
                else:
                    collaboration_manager.broadcast_to_room(
                        project_id,
                        {
                            "type": "simulation_completed",
                            "project_id": project_id,
                            "run_id": persisted_run_id,
                            "circuit_revision": target_rev,
                            "fingerprint": fingerprint,
                            "mode": mode.value,
                            "completed_at": now.isoformat(),
                            "summary": summary,
                        },
                    )
                    if not in_flight.terminal_future.done():
                        in_flight.terminal_future.set_result(persisted_response)

    except Exception as exc:
        logger.exception("Unexpected supervisor error for project %s: %s", project_id, exc)
        if not in_flight.terminal_future.done():
            in_flight.terminal_future.set_exception(exc)

    finally:
        # If timed out, drain the worker thread in background before releasing registry key
        if timed_out and worker_task is not None and not worker_task.done():
            try:
                await worker_task
            except Exception:
                pass

        in_flight.worker_done_event.set()
        await task_registry.unregister(key)


async def execute_project_simulation(
    project: Project,
    target_rev: int,
    circuit: CircuitDocument,
    payload: SimulateRequest,
    started_by: Optional[dict[str, Any]] = None,
) -> SimulationResponse:
    """
    Coordinates simulation execution through the deduplication registry.
    """
    effective_mode = (
        payload.analysis_override.mode.value
        if payload.analysis_override is not None
        else circuit.analysis.mode.value
    )
    engine = "ngspice" if payload.verify_with_ngspice else "mna"

    # Compute deterministic analysis hash for override
    if payload.analysis_override is not None:
        analysis_dict = payload.analysis_override.model_dump(mode="json")
        analysis_hash = canonicalize_jcs(analysis_dict)
    else:
        analysis_hash = ""

    key = DeduplicationKey(
        project_id=project.id,
        target_rev=target_rev,
        effective_mode=effective_mode,
        engine=engine,
        verify_with_ngspice=payload.verify_with_ngspice,
        analysis_hash=analysis_hash,
    )

    fingerprint = compute_circuit_fingerprint(circuit)

    in_flight, is_creator = await task_registry.get_or_register(key, fingerprint)

    if is_creator:
        # Broadcast simulation_started
        now_iso = datetime.now(timezone.utc).isoformat()
        collaboration_manager.broadcast_to_room(
            project.id,
            {
                "type": "simulation_started",
                "project_id": project.id,
                "circuit_revision": target_rev,
                "fingerprint": fingerprint,
                "mode": effective_mode,
                "started_at": now_iso,
                "started_by": started_by or {},
            },
        )

        supervisor_task = asyncio.create_task(
            _simulation_supervisor(
                in_flight=in_flight,
                circuit=circuit,
                analysis_override=payload.analysis_override,
                verify_with_ngspice=payload.verify_with_ngspice,
                started_by=started_by,
            )
        )
        in_flight.supervisor_task = supervisor_task

    # Await terminal future shielded against caller cancellation/disconnect
    return await asyncio.shield(in_flight.terminal_future)
