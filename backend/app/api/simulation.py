"""Validation and synchronous DC/AC/Transient simulation endpoints."""

from datetime import datetime, timezone
import json
import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.projects import get_owned_project
from app.api.workspaces import require_workspace
from app.core.exceptions import AppError
from app.db.models import ProjectRevision, SimulationRun, Workspace
from app.db.session import get_db
from app.engine import SingularCircuitError
from app.schemas.api import (
    SimulateCircuitRequest,
    SimulateRequest,
    SimulationResponse,
    ValidateCircuitRequest,
    ValidationResponse,
)
from app.schemas.circuit import AnalysisMode, CircuitDocument
from app.services.simulation_service import run_simulation, validate_circuit_document

simulation_router = APIRouter(tags=["simulation"])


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


@simulation_router.post("/circuits/validate", response_model=ValidationResponse)
def validate_ad_hoc_circuit(payload: ValidateCircuitRequest) -> ValidationResponse:
    """Validate an ad-hoc CircuitDocument without persistence."""
    return validate_circuit_document(payload.circuit)


@simulation_router.post("/circuits/simulate", response_model=SimulationResponse)
def simulate_ad_hoc_circuit(payload: SimulateCircuitRequest) -> SimulationResponse:
    """Run synchronous DC/AC/Transient simulation on an ad-hoc CircuitDocument without persistence."""
    if payload.engine not in ("mna", "ngspice"):
        raise AppError(
            status_code=422,
            code="UNSUPPORTED_ENGINE",
            message=f"Simulation engine '{payload.engine}' is not supported. Supported engines are: 'mna', 'ngspice'.",
            suggestion="Use 'mna' for primary mathematical simulation or 'ngspice' for independent verification.",
        )

    now = datetime.now(timezone.utc)

    try:
        mode, result_dict, ver_dict = run_simulation(
            payload.circuit,
            analysis_override=payload.analysis,
            verify_with_ngspice=(payload.engine == "ngspice"),
        )
        return SimulationResponse(
            run_id=str(uuid.uuid4()),
            project_id=None,
            revision=None,
            mode=mode,
            status="completed",
            result=result_dict,
            error=None,
            verification=ver_dict,
            created_at=now,
        )
    except SingularCircuitError as exc:
        raise AppError(
            status_code=422,
            code="SINGULAR_CIRCUIT",
            message=f"Circuit matrix is singular: {exc}",
            suggestion="Ensure the circuit has a ground reference component (GND) and no floating subcircuits or nodes.",
        ) from exc
    except ValueError as exc:
        raise AppError(
            status_code=422,
            code="SIMULATION_VALIDATION_ERROR",
            message=str(exc),
            suggestion="Verify that the circuit topology, connections, and analysis parameters are valid.",
        ) from exc
    except Exception as exc:
        raise AppError(
            status_code=422,
            code="SOLVER_ERROR",
            message=f"Simulation solver failed: {exc}",
            suggestion="Check component values and analysis settings for extreme or non-convergent conditions.",
        ) from exc


@simulation_router.post("/projects/{project_id}/validate", response_model=ValidationResponse)
def validate_project_circuit(
    project_id: str,
    workspace: Workspace = Depends(require_workspace),
    db: Session = Depends(get_db),
) -> ValidationResponse:
    project = get_owned_project(project_id, workspace, db)
    circuit = CircuitDocument.model_validate_json(project.circuit_json)
    return validate_circuit_document(circuit)


@simulation_router.post("/projects/{project_id}/simulate", response_model=SimulationResponse)
def simulate_project(
    project_id: str,
    payload: SimulateRequest,
    workspace: Workspace = Depends(require_workspace),
    db: Session = Depends(get_db),
) -> SimulationResponse:
    """Run synchronous DC/AC/Transient simulation on a project revision."""
    project = get_owned_project(project_id, workspace, db)
    target_rev = payload.revision if payload.revision is not None else project.current_revision

    rev_row = (
        db.query(ProjectRevision)
        .filter(
            ProjectRevision.project_id == project.id,
            ProjectRevision.revision == target_rev,
        )
        .one_or_none()
    )
    if rev_row is None:
        raise AppError(
            status_code=404,
            code="REVISION_NOT_FOUND",
            message=f"Revision {target_rev} for project '{project_id}' was not found.",
        )

    circuit = CircuitDocument.model_validate_json(rev_row.circuit_json)
    effective_mode = (
        payload.analysis_override.mode
        if payload.analysis_override is not None
        else circuit.analysis.mode
    )
    now = datetime.now(timezone.utc)

    try:
        mode, result_dict, ver_dict = run_simulation(
            circuit,
            analysis_override=payload.analysis_override,
            verify_with_ngspice=payload.verify_with_ngspice,
        )
        run = SimulationRun(
            project_id=project.id,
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
        return _to_simulation_response(run)

    except (SingularCircuitError, ValueError) as exc:
        err_code = (
            "SINGULAR_CIRCUIT"
            if isinstance(exc, SingularCircuitError)
            else "SIMULATION_VALIDATION_ERROR"
        )
        err_payload = {"code": err_code, "message": str(exc)}
        run = SimulationRun(
            project_id=project.id,
            revision=target_rev,
            mode=effective_mode.value,
            status="failed",
            result_json=None,
            error_json=json.dumps(err_payload),
            verification_json=None,
            created_at=now,
        )
        db.add(run)
        db.commit()
        db.refresh(run)
        raise AppError(
            status_code=422,
            code=err_code,
            message=f"{exc} (run_id={run.id})",
        ) from exc


@simulation_router.get(
    "/projects/{project_id}/simulations/{run_id}",
    response_model=SimulationResponse,
)
def get_simulation_run(
    project_id: str,
    run_id: str,
    workspace: Workspace = Depends(require_workspace),
    db: Session = Depends(get_db),
) -> SimulationResponse:
    project = get_owned_project(project_id, workspace, db)
    run = (
        db.query(SimulationRun)
        .filter(
            SimulationRun.id == run_id,
            SimulationRun.project_id == project.id,
        )
        .one_or_none()
    )
    if run is None:
        raise AppError(
            status_code=404,
            code="SIMULATION_RUN_NOT_FOUND",
            message=f"Simulation run '{run_id}' was not found.",
        )
    return _to_simulation_response(run)
