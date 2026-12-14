"""Compare-And-Swap (CAS) Worker for atomic circuit mutations and undo/redo."""

import asyncio
from datetime import datetime, timezone
import json
import logging
import random
import sqlite3
import threading
import time
from typing import Any, NamedTuple
import uuid

from app.core.canonical_json import canonical_json_dumps
from app.db.session import get_mutation_engine
from app.schemas.circuit import CircuitDocument
from app.services.circuit_diff import (
    apply_semantic_diff,
    build_undo_preconditions,
    compute_circuit_semantic_diff,
    evaluate_preconditions,
    invert_semantic_diff,
)

logger = logging.getLogger("circuit_checker.cas_worker")


class CancellationToken:
    """Cooperative cancellation token for an in-flight mutation worker."""

    def __init__(self) -> None:
        self._cancelled = threading.Event()

    def cancel(self) -> None:
        self._cancelled.set()

    @property
    def is_cancelled(self) -> bool:
        return self._cancelled.is_set()


class ActiveWorkerTracker:
    """Thread-safe registry of active mutation workers and their cancellation tokens."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._workers: dict[str, CancellationToken] = {}

    def register(self, op_id: str) -> CancellationToken:
        with self._lock:
            if op_id in self._workers:
                return self._workers[op_id]
            token = CancellationToken()
            self._workers[op_id] = token
            return token

    def cancel(self, op_id: str) -> bool:
        with self._lock:
            token = self._workers.get(op_id)
            if token is not None:
                token.cancel()
                return True
            return False

    def unregister(self, op_id: str) -> None:
        with self._lock:
            self._workers.pop(op_id, None)

    def is_active(self, op_id: str) -> bool:
        with self._lock:
            return op_id in self._workers


active_worker_tracker = ActiveWorkerTracker()


class MutationResult(NamedTuple):
    success: bool
    revision: int | None = None
    status_code: int = 200
    error_code: str | None = None
    error_message: str | None = None
    circuit_json: str | None = None


def _check_op_committed(op_id: str) -> int | None:
    """Check via fresh connection whether op_id was committed in project_operations."""
    engine = get_mutation_engine()
    raw_conn = engine.raw_connection()
    try:
        cursor = raw_conn.cursor()
        cursor.execute("SELECT revision FROM project_operations WHERE op_id = ?", (op_id,))
        row = cursor.fetchone()
        cursor.close()
        return row[0] if row else None
    finally:
        raw_conn.close()


def _mark_registry_status(
    op_id: str,
    status: str,
    result_revision: int | None = None,
    error_code: str | None = None,
) -> None:
    """Update operation_registry using a fresh connection."""
    engine = get_mutation_engine()
    raw_conn = engine.raw_connection()
    try:
        cursor = raw_conn.cursor()
        now_iso = datetime.now(timezone.utc).isoformat()
        cursor.execute(
            """
            UPDATE operation_registry
            SET status = ?, result_revision = ?, error_code = ?, updated_at = ?
            WHERE op_id = ?
            """,
            (status, result_revision, error_code, now_iso, op_id),
        )
        raw_conn.commit()
        cursor.close()
    except Exception as exc:
        logger.warning("Failed to update operation registry for %s: %s", op_id, exc)
    finally:
        raw_conn.close()


def execute_cas_mutation(
    op_id: str,
    project_id: str,
    base_revision: int,
    user_id: str | None,
    client_id: str,
    op_type: str,
    payload: dict[str, Any],
    inverse_payload: dict[str, Any] | None = None,
    forward_payload: dict[str, Any] | None = None,
    preconditions: dict[str, Any] | None = None,
    target_undo_op_id: str | None = None,
    target_redo_op_id: str | None = None,
    max_retries: int = 5,
) -> MutationResult:
    """Execute a single compare-and-swap mutation under SQLite BEGIN IMMEDIATE."""
    token = active_worker_tracker.register(op_id)
    engine = get_mutation_engine()

    try:
        for attempt in range(max_retries):
            if token.is_cancelled:
                _mark_registry_status(op_id, "REJECTED", error_code="CANCELLED")
                return MutationResult(
                    success=False,
                    status_code=409,
                    error_code="OPERATION_CANCELLED",
                    error_message="Operation was cancelled before completion.",
                )

            raw_conn = engine.raw_connection()
            # Set isolation_level to None for manual BEGIN IMMEDIATE control
            raw_conn.isolation_level = None
            cursor = raw_conn.cursor()

            try:
                cursor.execute("BEGIN IMMEDIATE")

                if token.is_cancelled:
                    cursor.execute("ROLLBACK")
                    _mark_registry_status(op_id, "REJECTED", error_code="CANCELLED")
                    return MutationResult(
                        success=False,
                        status_code=409,
                        error_code="OPERATION_CANCELLED",
                        error_message="Operation was cancelled while waiting for write lock.",
                    )

                # Check operation_registry under write lock to prevent tombstone overwrite
                cursor.execute(
                    "SELECT status, result_revision FROM operation_registry WHERE op_id = ?",
                    (op_id,),
                )
                reg_row = cursor.fetchone()
                if reg_row:
                    reg_status, reg_rev = reg_row[0], reg_row[1]
                    if reg_status == "REJECTED":
                        cursor.execute("ROLLBACK")
                        return MutationResult(
                            success=False,
                            status_code=409,
                            error_code="OPERATION_CANCELLED",
                            error_message="Operation was cancelled or tombstoned by client/reaper.",
                        )
                    elif reg_status == "COMMITTED":
                        cursor.execute(
                            "SELECT circuit_json FROM projects WHERE id = ?",
                            (project_id,),
                        )
                        proj_row = cursor.fetchone()
                        cursor.execute("ROLLBACK")
                        return MutationResult(
                            success=True,
                            revision=reg_rev,
                            circuit_json=proj_row[0] if proj_row else None,
                        )

                # Fetch current project revision and circuit JSON
                cursor.execute(
                    "SELECT current_revision, circuit_json FROM projects WHERE id = ?",
                    (project_id,),
                )
                proj_row = cursor.fetchone()
                if not proj_row:
                    cursor.execute("ROLLBACK")
                    _mark_registry_status(op_id, "REJECTED", error_code="PROJECT_NOT_FOUND")
                    return MutationResult(
                        success=False,
                        status_code=404,
                        error_code="PROJECT_NOT_FOUND",
                        error_message=f"Project '{project_id}' was not found.",
                    )

                curr_rev, curr_circuit_str = proj_row[0], proj_row[1]
                if curr_rev != base_revision:
                    cursor.execute("ROLLBACK")
                    _mark_registry_status(op_id, "REJECTED", error_code="REBASE_CONFLICT")
                    return MutationResult(
                        success=False,
                        status_code=409,
                        error_code="REBASE_CONFLICT",
                        error_message=(
                            f"Base revision conflict: expected {base_revision}, "
                            f"but database revision is {curr_rev}."
                        ),
                    )

                curr_doc = json.loads(curr_circuit_str)

                # Evaluate preconditions for undo or redo operations
                if target_undo_op_id or target_redo_op_id or op_type in ("undo", "redo"):
                    passed, err_msg = evaluate_preconditions(curr_doc, preconditions)
                    if not passed:
                        cursor.execute("ROLLBACK")
                        _mark_registry_status(op_id, "REJECTED", error_code="PRECONDITION_FAILED")
                        return MutationResult(
                            success=False,
                            status_code=409,
                            error_code="PRECONDITION_FAILED",
                            error_message=err_msg or "Safety preconditions failed.",
                        )

                # Compute new circuit document (supporting both semantic diffs and full snapshots)
                if op_type == "rest_document_replacement":
                    new_doc = payload
                else:
                    if (
                        isinstance(payload, dict)
                        and "components" in payload
                        and "metadata" in payload
                        and "components_added" not in payload
                    ):
                        new_doc = payload
                    elif (
                        isinstance(payload, dict)
                        and "components" in payload
                        and "components_added" not in payload
                    ):
                        # Malformed or partial circuit dictionary: attempt validation or assign directly
                        # so that schema validation can properly catch structural defects.
                        new_doc = payload
                    else:
                        new_doc = apply_semantic_diff(curr_doc, payload)

                # Validate resulting circuit document against canonical schema before staging
                try:
                    CircuitDocument.model_validate(new_doc)
                except Exception as val_exc:
                    cursor.execute("ROLLBACK")
                    _mark_registry_status(op_id, "REJECTED", error_code="INVALID_CIRCUIT_SCHEMA")
                    return MutationResult(
                        success=False,
                        status_code=400,
                        error_code="INVALID_CIRCUIT_SCHEMA",
                        error_message=f"Resulting circuit document failed schema validation: {val_exc}",
                    )

                new_rev = curr_rev + 1
                new_circuit_json = canonical_json_dumps(new_doc)
                now_iso = datetime.now(timezone.utc).isoformat()
                now_dt = datetime.now(timezone.utc)

                # Insert into project_revisions
                rev_id = str(uuid.uuid4())
                cursor.execute(
                    """
                    INSERT INTO project_revisions (id, project_id, revision, circuit_json, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (rev_id, project_id, new_rev, new_circuit_json, now_dt),
                )

                # Insert into project_operations
                stored_payload = forward_payload if forward_payload is not None else payload
                cursor.execute(
                    """
                    INSERT INTO project_operations (
                        op_id, project_id, revision, user_id, client_id,
                        op_type, payload_json, inverse_payload_json, preconditions_json,
                        undone_by_op_id, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        op_id,
                        project_id,
                        new_rev,
                        user_id,
                        client_id,
                        op_type,
                        canonical_json_dumps(stored_payload),
                        canonical_json_dumps(inverse_payload) if inverse_payload else None,
                        canonical_json_dumps(preconditions) if preconditions else None,
                        None,
                        now_dt,
                    ),
                )

                # If this operation undid an earlier operation, update target op
                if target_undo_op_id:
                    cursor.execute(
                        "UPDATE project_operations SET undone_by_op_id = ? WHERE op_id = ?",
                        (op_id, target_undo_op_id),
                    )

                # If this operation redid an earlier operation, clear undone_by_op_id
                if target_redo_op_id:
                    cursor.execute(
                        "UPDATE project_operations SET undone_by_op_id = NULL WHERE op_id = ?",
                        (target_redo_op_id,),
                    )

                # Update project record
                proj_name = None
                proj_desc = None
                if isinstance(new_doc, dict) and "metadata" in new_doc:
                    proj_name = new_doc["metadata"].get("name")
                    proj_desc = new_doc["metadata"].get("description")

                update_sql = """
                    UPDATE projects
                    SET current_revision = ?, circuit_json = ?, updated_at = ?
                """
                params = [new_rev, new_circuit_json, now_dt]
                if proj_name is not None:
                    update_sql += ", name = ?"
                    params.append(proj_name)
                if proj_desc is not None:
                    update_sql += ", description = ?"
                    params.append(proj_desc)
                update_sql += " WHERE id = ?"
                params.append(project_id)

                cursor.execute(update_sql, tuple(params))

                # Update operation_registry
                cursor.execute(
                    """
                    UPDATE operation_registry
                    SET status = 'COMMITTED', result_revision = ?, updated_at = ?
                    WHERE op_id = ?
                    """,
                    (new_rev, now_dt, op_id),
                )

                # User action history tracking
                if user_id:
                    cursor.execute(
                        """
                        SELECT COALESCE(MAX(sequence_number), 0)
                        FROM user_action_history
                        WHERE project_id = ? AND user_id = ? AND branch_id = 'main'
                        """,
                        (project_id, user_id),
                    )
                    max_seq_row = cursor.fetchone()
                    next_seq = (max_seq_row[0] if max_seq_row else 0) + 1

                    action_id = str(uuid.uuid4())
                    cursor.execute(
                        """
                        INSERT INTO user_action_history (
                            id, project_id, user_id, op_id, branch_id, sequence_number, state, created_at
                        ) VALUES (?, ?, ?, ?, 'main', ?, 'active', ?)
                        """,
                        (action_id, project_id, user_id, op_id, next_seq, now_dt),
                    )

                    if target_undo_op_id:
                        cursor.execute(
                            """
                            UPDATE user_action_history
                            SET state = 'undone'
                            WHERE project_id = ? AND user_id = ? AND op_id = ?
                            """,
                            (project_id, user_id, target_undo_op_id),
                        )

                    if target_redo_op_id:
                        cursor.execute(
                            """
                            UPDATE user_action_history
                            SET state = 'active'
                            WHERE project_id = ? AND user_id = ? AND op_id = ?
                            """,
                            (project_id, user_id, target_redo_op_id),
                        )

                # Pre-commit cancellation check
                if token.is_cancelled:
                    cursor.execute("ROLLBACK")
                    _mark_registry_status(op_id, "REJECTED", error_code="CANCELLED")
                    return MutationResult(
                        success=False,
                        status_code=409,
                        error_code="OPERATION_CANCELLED",
                        error_message="Operation was cancelled immediately before commit.",
                    )

                # Execute COMMIT with Ambiguous Outcome Recovery
                try:
                    cursor.execute("COMMIT")
                except Exception as commit_exc:
                    logger.error("COMMIT raised exception for %s: %s", op_id, commit_exc)
                    # Verify whether commit succeeded
                    try:
                        committed_rev = _check_op_committed(op_id)
                        if committed_rev is not None:
                            _mark_registry_status(op_id, "COMMITTED", result_revision=committed_rev)
                            return MutationResult(
                                success=True,
                                revision=committed_rev,
                                circuit_json=new_circuit_json,
                            )
                        else:
                            _mark_registry_status(op_id, "REJECTED", error_code="COMMIT_FAILED")
                            return MutationResult(
                                success=False,
                                status_code=500,
                                error_code="COMMIT_FAILED",
                                error_message="Commit failed and transaction was rolled back.",
                            )
                    except Exception as verify_exc:
                        logger.critical("Failed to verify commit outcome for %s: %s", op_id, verify_exc)
                        _mark_registry_status(op_id, "UNCERTAIN", error_code="COMMIT_UNCERTAIN")
                        return MutationResult(
                            success=False,
                            status_code=503,
                            error_code="COMMIT_UNCERTAIN",
                            error_message="Database commit outcome could not be verified.",
                        )

                return MutationResult(
                    success=True,
                    revision=new_rev,
                    circuit_json=new_circuit_json,
                )

            except (sqlite3.OperationalError, Exception) as exc:
                try:
                    cursor.execute("ROLLBACK")
                except Exception:
                    pass

                is_busy = "database is locked" in str(exc).lower() or "busy" in str(exc).lower()
                if is_busy and attempt < max_retries - 1:
                    backoff = (0.05 * (2 ** attempt)) + random.uniform(0.01, 0.05)
                    logger.warning(
                        "SQLite busy on attempt %d for %s; backing off %.3fs",
                        attempt + 1,
                        op_id,
                        backoff,
                    )
                    time.sleep(backoff)
                    continue

                logger.error("Mutation failed for %s on attempt %d: %s", op_id, attempt + 1, exc)
                _mark_registry_status(op_id, "REJECTED", error_code="MUTATION_ERROR")
                return MutationResult(
                    success=False,
                    status_code=500,
                    error_code="MUTATION_ERROR",
                    error_message=str(exc),
                )
            finally:
                cursor.close()
                raw_conn.close()

        _mark_registry_status(op_id, "REJECTED", error_code="LOCK_TIMEOUT")
        return MutationResult(
            success=False,
            status_code=409,
            error_code="LOCK_TIMEOUT",
            error_message="Could not acquire database lock within retry deadline.",
        )
    finally:
        active_worker_tracker.unregister(op_id)


async def async_execute_cas_mutation(*args: Any, **kwargs: Any) -> MutationResult:
    """Async wrapper to offload blocking SQLite mutation to worker thread."""
    return await asyncio.to_thread(execute_cas_mutation, *args, **kwargs)
