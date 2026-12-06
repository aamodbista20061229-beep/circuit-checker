"""Independent verification comparing MNA solvers against ngspice."""

from dataclasses import dataclass
from enum import Enum

from app.engine.ac_solver import ACAnalysisResult
from app.engine.dc_solver import DCAnalysisResult
from app.engine.netlist import CanonicalNetlist
from app.engine.transient_solver import TransientAnalysisResult
from app.schemas.circuit import AnalysisMode
from app.verification.ngspice_exporter import export_ngspice_netlist
from app.verification.ngspice_parser import (
    NgspiceParseError,
    parse_ac_output,
    parse_dc_output,
    parse_transient_output,
)
from app.verification.ngspice_runner import run_ngspice


class VerificationStatus(str, Enum):
    """Canonical verification status levels."""

    VERIFIED = "verified"
    VERIFIED_WITH_DIFFERENCES = "verified_with_differences"
    MISMATCH_DETECTED = "mismatch_detected"
    SIMULATION_FAILED = "simulation_failed"
    VERIFICATION_UNAVAILABLE = "verification_unavailable"


@dataclass(frozen=True)
class QuantityComparison:
    """Comparison metrics for a single node voltage or component current."""

    label: str
    mna_value: float | complex
    spice_value: float | complex
    abs_error: float
    rel_error: float
    within_tolerance: bool


@dataclass(frozen=True)
class VerificationReport:
    """Complete independent verification report."""

    circuit_id: str
    mode: AnalysisMode
    status: VerificationStatus
    max_abs_error: float
    max_rel_error: float
    comparisons: tuple[QuantityComparison, ...]
    limitations: tuple[str, ...] = ()
    error_message: str | None = None


def _rel_error(mna_val: float | complex, spice_val: float | complex, eps: float = 1e-12) -> float:
    return abs(mna_val - spice_val) / max(abs(spice_val), eps)


def _interp_series(
    spice_times: tuple[float, ...],
    spice_vals: tuple[float, ...],
    target_t: float,
) -> float:
    if target_t <= spice_times[0]:
        return spice_vals[0]
    if target_t >= spice_times[-1]:
        return spice_vals[-1]
    lo, hi = 0, len(spice_times) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if spice_times[mid] <= target_t:
            lo = mid
        else:
            hi = mid
    t0, t1 = spice_times[lo], spice_times[hi]
    if t1 == t0:
        return spice_vals[lo]
    alpha = (target_t - t0) / (t1 - t0)
    return spice_vals[lo] + alpha * (spice_vals[hi] - spice_vals[lo])


def verify_dc(
    netlist: CanonicalNetlist,
    mna_result: DCAnalysisResult,
    *,
    abs_tol: float = 1e-6,
    rel_tol: float = 1e-4,
) -> VerificationReport:
    """Verify DCAnalysisResult against ngspice."""
    bundle = export_ngspice_netlist(netlist, mode=AnalysisMode.DC)
    run = run_ngspice(bundle.netlist_text, output_filename=bundle.output_filename)
    if not run.available:
        return VerificationReport(
            circuit_id=netlist.circuit_id,
            mode=AnalysisMode.DC,
            status=VerificationStatus.VERIFICATION_UNAVAILABLE,
            max_abs_error=0.0,
            max_rel_error=0.0,
            comparisons=(),
            error_message=run.stderr_excerpt,
        )
    if not run.succeeded or run.output_text is None:
        return VerificationReport(
            circuit_id=netlist.circuit_id,
            mode=AnalysisMode.DC,
            status=VerificationStatus.SIMULATION_FAILED,
            max_abs_error=0.0,
            max_rel_error=0.0,
            comparisons=(),
            error_message=run.stderr_excerpt or "ngspice DC simulation failed.",
        )

    try:
        spice = parse_dc_output(run.output_text, bundle)
    except NgspiceParseError as exc:
        return VerificationReport(
            circuit_id=netlist.circuit_id,
            mode=AnalysisMode.DC,
            status=VerificationStatus.SIMULATION_FAILED,
            max_abs_error=0.0,
            max_rel_error=0.0,
            comparisons=(),
            error_message=str(exc),
        )

    comps: list[QuantityComparison] = []
    for nid, mna_v in sorted(mna_result.node_voltages.items()):
        if nid == 0 or nid not in spice.node_voltages:
            continue
        sp_v = spice.node_voltages[nid]
        ae = abs(mna_v - sp_v)
        re = _rel_error(mna_v, sp_v)
        ok = ae <= abs_tol or re <= rel_tol
        comps.append(QuantityComparison(f"V(n{nid})", mna_v, sp_v, ae, re, ok))

    for cid, mna_i in sorted(mna_result.branch_currents.items()):
        if cid not in spice.component_currents:
            continue
        sp_i = spice.component_currents[cid]
        ae = abs(mna_i - sp_i)
        re = _rel_error(mna_i, sp_i)
        ok = ae <= abs_tol or re <= rel_tol
        comps.append(QuantityComparison(f"I({cid})", mna_i, sp_i, ae, re, ok))

    max_ae = max((c.abs_error for c in comps), default=0.0)
    max_re = max((c.rel_error for c in comps), default=0.0)
    status = (
        VerificationStatus.VERIFIED
        if all(c.within_tolerance for c in comps)
        else VerificationStatus.MISMATCH_DETECTED
    )
    return VerificationReport(
        circuit_id=netlist.circuit_id,
        mode=AnalysisMode.DC,
        status=status,
        max_abs_error=max_ae,
        max_rel_error=max_re,
        comparisons=tuple(comps),
    )


def verify_ac(
    netlist: CanonicalNetlist,
    mna_result: ACAnalysisResult,
    *,
    abs_tol: float = 1e-6,
    rel_tol: float = 1e-4,
) -> VerificationReport:
    """Verify ACAnalysisResult against ngspice."""
    bundle = export_ngspice_netlist(
        netlist, mode=AnalysisMode.AC, frequency_hz=mna_result.frequency_hz
    )
    run = run_ngspice(bundle.netlist_text, output_filename=bundle.output_filename)
    if not run.available:
        return VerificationReport(
            circuit_id=netlist.circuit_id,
            mode=AnalysisMode.AC,
            status=VerificationStatus.VERIFICATION_UNAVAILABLE,
            max_abs_error=0.0,
            max_rel_error=0.0,
            comparisons=(),
            error_message=run.stderr_excerpt,
        )
    if not run.succeeded or run.output_text is None:
        return VerificationReport(
            circuit_id=netlist.circuit_id,
            mode=AnalysisMode.AC,
            status=VerificationStatus.SIMULATION_FAILED,
            max_abs_error=0.0,
            max_rel_error=0.0,
            comparisons=(),
            error_message=run.stderr_excerpt or "ngspice AC simulation failed.",
        )

    try:
        spice = parse_ac_output(run.output_text, bundle)
    except NgspiceParseError as exc:
        return VerificationReport(
            circuit_id=netlist.circuit_id,
            mode=AnalysisMode.AC,
            status=VerificationStatus.SIMULATION_FAILED,
            max_abs_error=0.0,
            max_rel_error=0.0,
            comparisons=(),
            error_message=str(exc),
        )

    comps: list[QuantityComparison] = []
    for nid, mna_v in sorted(mna_result.node_voltages.items()):
        if nid == 0 or nid not in spice.node_voltages:
            continue
        sp_v = spice.node_voltages[nid]
        ae = abs(mna_v - sp_v)
        re = _rel_error(mna_v, sp_v)
        ok = ae <= abs_tol or re <= rel_tol
        comps.append(QuantityComparison(f"V(n{nid})", mna_v, sp_v, ae, re, ok))

    for cid, mna_i in sorted(mna_result.branch_currents.items()):
        if cid not in spice.component_currents:
            continue
        sp_i = spice.component_currents[cid]
        ae = abs(mna_i - sp_i)
        re = _rel_error(mna_i, sp_i)
        ok = ae <= abs_tol or re <= rel_tol
        comps.append(QuantityComparison(f"I({cid})", mna_i, sp_i, ae, re, ok))

    max_ae = max((c.abs_error for c in comps), default=0.0)
    max_re = max((c.rel_error for c in comps), default=0.0)
    status = (
        VerificationStatus.VERIFIED
        if all(c.within_tolerance for c in comps)
        else VerificationStatus.MISMATCH_DETECTED
    )
    return VerificationReport(
        circuit_id=netlist.circuit_id,
        mode=AnalysisMode.AC,
        status=status,
        max_abs_error=max_ae,
        max_rel_error=max_re,
        comparisons=tuple(comps),
        limitations=(
            "ngspice AC wrdata exposes node voltages and voltage-source branch currents; passive/current-source AC device currents are not exported.",
        ),
    )


def verify_transient(
    netlist: CanonicalNetlist,
    mna_result: TransientAnalysisResult,
    *,
    rel_tol: float = 2e-2,
) -> VerificationReport:
    """Verify TransientAnalysisResult against ngspice using linear interpolation and scale-aware tolerances."""
    bundle = export_ngspice_netlist(
        netlist,
        mode=AnalysisMode.TRANSIENT,
        t_stop_s=mna_result.t_stop_s,
        t_step_s=mna_result.t_step_s,
    )
    run = run_ngspice(bundle.netlist_text, output_filename=bundle.output_filename)
    if not run.available:
        return VerificationReport(
            circuit_id=netlist.circuit_id,
            mode=AnalysisMode.TRANSIENT,
            status=VerificationStatus.VERIFICATION_UNAVAILABLE,
            max_abs_error=0.0,
            max_rel_error=0.0,
            comparisons=(),
            error_message=run.stderr_excerpt,
        )
    if not run.succeeded or run.output_text is None:
        return VerificationReport(
            circuit_id=netlist.circuit_id,
            mode=AnalysisMode.TRANSIENT,
            status=VerificationStatus.SIMULATION_FAILED,
            max_abs_error=0.0,
            max_rel_error=0.0,
            comparisons=(),
            error_message=run.stderr_excerpt or "ngspice transient simulation failed.",
        )

    try:
        spice = parse_transient_output(run.output_text, bundle)
    except NgspiceParseError as exc:
        return VerificationReport(
            circuit_id=netlist.circuit_id,
            mode=AnalysisMode.TRANSIENT,
            status=VerificationStatus.SIMULATION_FAILED,
            max_abs_error=0.0,
            max_rel_error=0.0,
            comparisons=(),
            error_message=str(exc),
        )

    comps: list[QuantityComparison] = []
    for nid, mna_series in sorted(mna_result.node_voltages.items()):
        if nid == 0 or nid not in spice.node_voltages:
            continue
        sp_series = spice.node_voltages[nid]
        scale = max((abs(v) for v in sp_series), default=0.0)
        abs_tol = max(1e-9, 1e-3 * scale)
        worst_ae = 0.0
        worst_re = 0.0
        worst_mna = mna_series[-1]
        worst_sp = sp_series[-1]
        for t, mna_v in zip(mna_result.time_points, mna_series):
            sp_v = _interp_series(spice.time_points, sp_series, t)
            ae = abs(mna_v - sp_v)
            re = _rel_error(mna_v, sp_v)
            if ae > worst_ae:
                worst_ae, worst_re, worst_mna, worst_sp = ae, re, mna_v, sp_v
        ok = worst_ae <= abs_tol or worst_re <= rel_tol
        comps.append(QuantityComparison(f"V(n{nid})", worst_mna, worst_sp, worst_ae, worst_re, ok))

    for cid, mna_series in sorted(mna_result.branch_currents.items()):
        if cid not in spice.component_currents:
            continue
        sp_series = spice.component_currents[cid]
        scale = max((abs(v) for v in sp_series), default=0.0)
        abs_tol = max(1e-9, 1e-3 * scale)
        worst_ae = 0.0
        worst_re = 0.0
        worst_mna = mna_series[-1]
        worst_sp = sp_series[-1]
        for t, mna_i in zip(mna_result.time_points, mna_series):
            sp_i = _interp_series(spice.time_points, sp_series, t)
            ae = abs(mna_i - sp_i)
            re = _rel_error(mna_i, sp_i)
            if ae > worst_ae:
                worst_ae, worst_re, worst_mna, worst_sp = ae, re, mna_i, sp_i
        ok = worst_ae <= abs_tol or worst_re <= rel_tol
        comps.append(QuantityComparison(f"I({cid})", worst_mna, worst_sp, worst_ae, worst_re, ok))

    max_ae = max((c.abs_error for c in comps), default=0.0)
    max_re = max((c.rel_error for c in comps), default=0.0)
    status = (
        VerificationStatus.VERIFIED
        if all(c.within_tolerance for c in comps)
        else VerificationStatus.MISMATCH_DETECTED
    )
    return VerificationReport(
        circuit_id=netlist.circuit_id,
        mode=AnalysisMode.TRANSIENT,
        status=status,
        max_abs_error=max_ae,
        max_rel_error=max_re,
        comparisons=tuple(comps),
    )
