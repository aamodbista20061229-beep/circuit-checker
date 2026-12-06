"""Deterministic circuit validation and diagnostics engine."""

from collections import defaultdict, deque
from dataclasses import dataclass, field
from enum import Enum
import math

from app.engine.graph import ElectricalGraph, TerminalKey
from app.schemas.circuit import AnalysisMode, CircuitDocument
from app.schemas.components import (
    ACVoltageSourceComponent,
    Component,
    ComponentType,
    DCVoltageSourceComponent,
)


class DiagnosticSeverity(str, Enum):
    """Canonical validation diagnostic severity levels."""

    ERROR = "error"
    WARNING = "warning"
    INFO = "info"


_SEVERITY_RANK: dict[DiagnosticSeverity, int] = {
    DiagnosticSeverity.ERROR: 0,
    DiagnosticSeverity.WARNING: 1,
    DiagnosticSeverity.INFO: 2,
}


@dataclass(frozen=True)
class Diagnostic:
    """Structured, deterministic circuit validation diagnostic."""

    code: str
    severity: DiagnosticSeverity
    message: str
    component_ids: tuple[str, ...] = ()
    terminal_keys: tuple[TerminalKey, ...] = ()
    node_ids: tuple[str, ...] = ()
    metadata: dict[str, str | float | int | bool] = field(default_factory=dict)


@dataclass(frozen=True)
class AnalysisReadiness:
    """Independent structural readiness per V1 analysis mode."""

    dc: bool
    ac: bool
    transient: bool


@dataclass(frozen=True)
class ValidationResult:
    """Complete validation outcome for a CircuitDocument + ElectricalGraph."""

    circuit_id: str
    is_valid: bool
    diagnostics: tuple[Diagnostic, ...]
    errors: tuple[Diagnostic, ...]
    warnings: tuple[Diagnostic, ...]
    info: tuple[Diagnostic, ...]
    readiness: AnalysisReadiness


def _normalize_phase_deg(phase_deg: float) -> float:
    """Normalize angle in degrees to (-180, 180]."""
    wrapped = (phase_deg + 180.0) % 360.0 - 180.0
    if math.isclose(wrapped, -180.0, abs_tol=1e-12):
        return 180.0
    return wrapped


def _close(a: float, b: float) -> bool:
    return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-12)


def _check_components_and_ground(
    circuit: CircuitDocument,
    graph: ElectricalGraph,
) -> tuple[list[Diagnostic], bool]:
    diagnostics: list[Diagnostic] = []
    non_ground = [c for c in circuit.components if c.type != ComponentType.GROUND]
    has_non_ground = len(non_ground) > 0

    if not has_non_ground:
        diagnostics.append(
            Diagnostic(
                code="NO_COMPONENTS",
                severity=DiagnosticSeverity.ERROR,
                message="Circuit contains no non-ground components.",
            )
        )
        return diagnostics, False

    if len(graph.ground_node_ids) == 0:
        diagnostics.append(
            Diagnostic(
                code="MISSING_GROUND",
                severity=DiagnosticSeverity.WARNING,
                message="Circuit has no ground reference node.",
            )
        )

    source_types = {
        ComponentType.DC_VOLTAGE_SOURCE,
        ComponentType.AC_VOLTAGE_SOURCE,
        ComponentType.DC_CURRENT_SOURCE,
        ComponentType.AC_CURRENT_SOURCE,
    }
    if not any(c.type in source_types for c in non_ground):
        diagnostics.append(
            Diagnostic(
                code="NO_INDEPENDENT_SOURCE",
                severity=DiagnosticSeverity.INFO,
                message="Circuit has no independent sources; response will be zero-input.",
            )
        )

    return diagnostics, True


def _check_terminals_and_junctions(
    circuit: CircuitDocument,
    graph: ElectricalGraph,
) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    ground_comp_ids = {
        c.id for c in circuit.components if c.type == ComponentType.GROUND
    }

    for node in graph.nodes.values():
        if len(node.terminals) == 0 and len(node.junction_ids) > 0:
            diagnostics.append(
                Diagnostic(
                    code="ISOLATED_JUNCTION",
                    severity=DiagnosticSeverity.INFO,
                    message=f"Junction(s) {', '.join(node.junction_ids)} are not connected to any component terminal.",
                    node_ids=(node.id,),
                )
            )
        elif len(node.terminals) == 1:
            tkey = node.terminals[0]
            if tkey.component_id not in ground_comp_ids:
                diagnostics.append(
                    Diagnostic(
                        code="UNCONNECTED_TERMINAL",
                        severity=DiagnosticSeverity.WARNING,
                        message=f"Terminal '{tkey.component_id}.{tkey.terminal_id}' is not connected to any other component.",
                        component_ids=(tkey.component_id,),
                        terminal_keys=(tkey,),
                        node_ids=(node.id,),
                    )
                )

    return diagnostics


def _check_bipartite_subcircuits(
    circuit: CircuitDocument,
    graph: ElectricalGraph,
) -> list[Diagnostic]:
    """Traverse component-node bipartite graph to find disconnected/floating sections."""
    non_ground = [c for c in circuit.components if c.type != ComponentType.GROUND]
    if not non_ground:
        return []

    node_to_comps: dict[str, set[str]] = defaultdict(set)
    comp_to_nodes: dict[str, set[str]] = {}
    for comp in non_ground:
        nids = set(graph.get_component_nodes(comp.id, [t.id for t in comp.terminals]))
        comp_to_nodes[comp.id] = nids
        for nid in nids:
            node_to_comps[nid].add(comp.id)

    visited_comps: set[str] = set()
    subcircuits: list[tuple[tuple[str, ...], tuple[str, ...]]] = []

    for comp in sorted(non_ground, key=lambda c: c.id):
        if comp.id in visited_comps:
            continue
        queue: deque[str] = deque([comp.id])
        visited_comps.add(comp.id)
        sub_comps: set[str] = set()
        sub_nodes: set[str] = set()

        while queue:
            cid = queue.popleft()
            sub_comps.add(cid)
            for nid in comp_to_nodes[cid]:
                sub_nodes.add(nid)
                for neighbor_cid in node_to_comps[nid]:
                    if neighbor_cid not in visited_comps:
                        visited_comps.add(neighbor_cid)
                        queue.append(neighbor_cid)

        subcircuits.append((tuple(sorted(sub_comps)), tuple(sorted(sub_nodes))))

    diagnostics: list[Diagnostic] = []
    if len(subcircuits) > 1:
        diagnostics.append(
            Diagnostic(
                code="DISCONNECTED_SUBCIRCUIT",
                severity=DiagnosticSeverity.WARNING,
                message=f"Circuit contains {len(subcircuits)} disconnected subcircuits.",
                component_ids=tuple(sorted(c.id for c in non_ground)),
                metadata={"subcircuit_count": len(subcircuits)},
            )
        )

    if len(graph.ground_node_ids) > 0:
        ground_set = set(graph.ground_node_ids)
        for sub_comps, sub_nodes in subcircuits:
            if not any(nid in ground_set for nid in sub_nodes):
                diagnostics.append(
                    Diagnostic(
                        code="FLOATING_SUBCIRCUIT",
                        severity=DiagnosticSeverity.WARNING,
                        message=f"Subcircuit ({', '.join(sub_comps)}) has no ground reference.",
                        component_ids=sub_comps,
                        node_ids=sub_nodes,
                    )
                )

    return diagnostics


@dataclass(frozen=True)
class _OrientedVoltageSource:
    component_id: str
    kind: str  # "dc" | "ac"
    v_dc: float
    amplitude: float
    frequency: float
    phase_deg: float


def _orient_voltage_source(
    comp: DCVoltageSourceComponent | ACVoltageSourceComponent,
    n_pos: str,
    n_neg: str,
) -> _OrientedVoltageSource:
    invert = n_pos > n_neg
    sign = -1.0 if invert else 1.0
    if isinstance(comp, DCVoltageSourceComponent):
        return _OrientedVoltageSource(
            component_id=comp.id,
            kind="dc",
            v_dc=sign * comp.parameters.voltage,
            amplitude=0.0,
            frequency=0.0,
            phase_deg=0.0,
        )
    phase = comp.parameters.phase_deg + (180.0 if invert else 0.0)
    return _OrientedVoltageSource(
        component_id=comp.id,
        kind="ac",
        v_dc=sign * comp.parameters.dc_offset,
        amplitude=comp.parameters.amplitude,
        frequency=comp.parameters.frequency,
        phase_deg=_normalize_phase_deg(phase),
    )


def _sources_compatible_in_mode(
    s1: _OrientedVoltageSource,
    s2: _OrientedVoltageSource,
    mode: AnalysisMode,
) -> bool:
    if mode == AnalysisMode.DC:
        return _close(s1.v_dc, s2.v_dc)
    if mode == AnalysisMode.AC:
        a1_zero = _close(s1.amplitude, 0.0)
        a2_zero = _close(s2.amplitude, 0.0)
        if a1_zero and a2_zero:
            return True
        if a1_zero or a2_zero:
            return False
        return (
            _close(s1.amplitude, s2.amplitude)
            and _close(s1.frequency, s2.frequency)
            and _close(s1.phase_deg, s2.phase_deg)
        )
    # AnalysisMode.TRANSIENT
    if not _close(s1.v_dc, s2.v_dc):
        return False
    a1_zero = _close(s1.amplitude, 0.0)
    a2_zero = _close(s2.amplitude, 0.0)
    if a1_zero and a2_zero:
        return True
    if a1_zero or a2_zero:
        return False
    return (
        _close(s1.amplitude, s2.amplitude)
        and _close(s1.frequency, s2.frequency)
        and _close(s1.phase_deg, s2.phase_deg)
    )


def _check_voltage_sources(
    circuit: CircuitDocument,
    graph: ElectricalGraph,
) -> tuple[list[Diagnostic], dict[AnalysisMode, bool]]:
    """Check shorted and parallel-conflicting ideal voltage sources per mode."""
    diagnostics: list[Diagnostic] = []
    mode_blocked: dict[AnalysisMode, bool] = {
        AnalysisMode.DC: False,
        AnalysisMode.AC: False,
        AnalysisMode.TRANSIENT: False,
    }

    by_pair: dict[tuple[str, str], list[_OrientedVoltageSource]] = defaultdict(list)

    for comp in circuit.components:
        if not isinstance(comp, (DCVoltageSourceComponent, ACVoltageSourceComponent)):
            continue
        n_pos, n_neg = graph.get_component_nodes(comp.id, [t.id for t in comp.terminals])
        if n_pos == n_neg:
            diagnostics.append(
                Diagnostic(
                    code="VOLTAGE_SOURCE_SHORT_CIRCUIT",
                    severity=DiagnosticSeverity.ERROR,
                    message=f"Ideal voltage source '{comp.id}' is short-circuited across node '{n_pos}'.",
                    component_ids=(comp.id,),
                    node_ids=(n_pos,),
                )
            )
            for m in AnalysisMode:
                mode_blocked[m] = True
            continue

        pair = (min(n_pos, n_neg), max(n_pos, n_neg))
        by_pair[pair].append(_orient_voltage_source(comp, n_pos, n_neg))

    for pair, sources in sorted(by_pair.items()):
        if len(sources) < 2:
            continue
        ref = sources[0]
        for mode in AnalysisMode:
            if any(not _sources_compatible_in_mode(ref, other, mode) for other in sources[1:]):
                mode_blocked[mode] = True
                if mode == circuit.analysis.mode:
                    comp_ids = tuple(sorted(s.component_id for s in sources))
                    diagnostics.append(
                        Diagnostic(
                            code="CONFLICTING_VOLTAGE_SOURCES",
                            severity=DiagnosticSeverity.ERROR,
                            message=(
                                f"Conflicting ideal voltage sources ({', '.join(comp_ids)}) "
                                f"connected across nodes {pair[0]} and {pair[1]} for {mode.value} analysis."
                            ),
                            component_ids=comp_ids,
                            node_ids=pair,
                            metadata={"analysis_mode": mode.value},
                        )
                    )

    return diagnostics, mode_blocked


def validate_circuit(
    circuit: CircuitDocument,
    graph: ElectricalGraph,
) -> ValidationResult:
    """Validate a CircuitDocument and ElectricalGraph without mutating either."""
    diagnostics: list[Diagnostic] = []

    comp_diags, has_non_ground = _check_components_and_ground(circuit, graph)
    diagnostics.extend(comp_diags)
    diagnostics.extend(_check_terminals_and_junctions(circuit, graph))
    diagnostics.extend(_check_bipartite_subcircuits(circuit, graph))

    vs_diags, mode_blocked = _check_voltage_sources(circuit, graph)
    diagnostics.extend(vs_diags)

    diagnostics.sort(
        key=lambda d: (
            _SEVERITY_RANK[d.severity],
            d.code,
            d.component_ids,
            d.terminal_keys,
            d.node_ids,
        )
    )

    errors = tuple(d for d in diagnostics if d.severity == DiagnosticSeverity.ERROR)
    warnings = tuple(d for d in diagnostics if d.severity == DiagnosticSeverity.WARNING)
    info = tuple(d for d in diagnostics if d.severity == DiagnosticSeverity.INFO)

    readiness = AnalysisReadiness(
        dc=has_non_ground and not mode_blocked[AnalysisMode.DC],
        ac=has_non_ground and not mode_blocked[AnalysisMode.AC],
        transient=has_non_ground and not mode_blocked[AnalysisMode.TRANSIENT],
    )
    is_valid = len(errors) == 0

    return ValidationResult(
        circuit_id=circuit.circuit_id,
        is_valid=is_valid,
        diagnostics=tuple(diagnostics),
        errors=errors,
        warnings=warnings,
        info=info,
        readiness=readiness,
    )
