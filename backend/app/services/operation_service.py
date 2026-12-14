"""Service managing operation idempotency, registration, reconciliation, and tombstoning."""

from datetime import datetime, timezone, timedelta
import logging
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.models import OperationRegistry, ProjectOperation
from app.db.session import get_session_factory
from app.services.cas_worker import active_worker_tracker

logger = logging.getLogger("circuit_checker.operation_service")


def register_operation(
    db: Session,
    op_id: str,
    project_id: str,
    client_id: str,
    base_revision: int,
) -> tuple[str, int | None, str | None]:
    """Register an incoming operation for idempotency.

    Returns:
        (status, result_revision, error_code)
        If status == "NEW", the caller must execute the mutation.
        If status in ("COMMITTED", "REJECTED", "PENDING", "PROCESSING"),
        the operation is already known.
    """
    existing = db.execute(
        select(OperationRegistry).filter_by(op_id=op_id)
    ).scalar_one_or_none()

    if existing is not None:
        return existing.status, existing.result_revision, existing.error_code

    now = datetime.now(timezone.utc)
    entry = OperationRegistry(
        op_id=op_id,
        project_id=project_id,
        client_id=client_id,
        base_revision=base_revision,
        status="PENDING",
        result_revision=None,
        error_code=None,
        created_at=now,
        updated_at=now,
    )
    db.add(entry)
    try:
        db.commit()
        return "NEW", None, None
    except Exception as exc:
        db.rollback()
        # Race condition: another thread inserted it
        existing = db.execute(
            select(OperationRegistry).filter_by(op_id=op_id)
        ).scalar_one_or_none()
        if existing is not None:
            return existing.status, existing.result_revision, existing.error_code
        logger.error("Failed to register operation %s: %s", op_id, exc)
        raise


def reconcile_operation(
    db: Session,
    project_id: str,
    op_id: str,
) -> dict[str, Any]:
    """Atomic reconciliation endpoint logic for client timeouts/reconnects."""
    entry = db.execute(
        select(OperationRegistry).filter_by(op_id=op_id, project_id=project_id)
    ).scalar_one_or_none()

    if entry is None:
        return {"status": "NOT_FOUND"}

    if entry.status == "COMMITTED":
        return {
            "status": "COMMITTED",
            "revision": entry.result_revision,
        }

    if entry.status == "REJECTED":
        return {
            "status": "REJECTED",
            "error_code": entry.error_code,
        }

    # If worker is currently executing:
    if active_worker_tracker.is_active(op_id):
        # Cooperatively request cancellation
        active_worker_tracker.cancel(op_id)
        return {
            "status": "PROCESSING",
            "cancellation_requested": True,
        }

    # Worker is not active: check authoritative project_operations ledger
    op_record = db.execute(
        select(ProjectOperation).filter_by(op_id=op_id, project_id=project_id)
    ).scalar_one_or_none()

    now = datetime.now(timezone.utc)
    if op_record is not None:
        # Commit actually completed!
        entry.status = "COMMITTED"
        entry.result_revision = op_record.revision
        entry.updated_at = now
        db.commit()
        return {
            "status": "COMMITTED",
            "revision": op_record.revision,
        }

    # Not committed and worker not active: write CLIENT_TOMBSTONE
    entry.status = "REJECTED"
    entry.error_code = "CLIENT_TOMBSTONE"
    entry.updated_at = now
    db.commit()
    return {
        "status": "REJECTED",
        "error_code": "CLIENT_TOMBSTONE",
    }


def reap_stale_operations(db: Session | None = None, stale_threshold_seconds: int = 45) -> int:
    """Sweep and reconcile stale PENDING or PROCESSING operations older than stale_threshold_seconds."""
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=stale_threshold_seconds)
    reaped = 0

    def _sweep_session(session: Session) -> int:
        nonlocal reaped
        stale_entries = session.execute(
            select(OperationRegistry).filter(
                OperationRegistry.status.in_(["PENDING", "PROCESSING"]),
                OperationRegistry.updated_at < cutoff,
            )
        ).scalars().all()

        for entry in stale_entries:
            if active_worker_tracker.is_active(entry.op_id):
                continue

            op_record = session.execute(
                select(ProjectOperation).filter_by(op_id=entry.op_id)
            ).scalar_one_or_none()

            now = datetime.now(timezone.utc)
            if op_record is not None:
                entry.status = "COMMITTED"
                entry.result_revision = op_record.revision
                entry.updated_at = now
            else:
                entry.status = "REJECTED"
                entry.error_code = "STALE_OPERATION"
                entry.updated_at = now

            reaped += 1

        if reaped > 0:
            session.commit()
            logger.info("Reaped %d stale operations.", reaped)
        return reaped

    if db is not None:
        return _sweep_session(db)
    else:
        factory = get_session_factory()
        with factory() as session:
            return _sweep_session(session)
