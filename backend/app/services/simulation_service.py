"""Service orchestrating graph reconstruction, validation, MNA simulation, and ngspice verification."""

from collections.abc import Mapping
from dataclasses import asdict
from typing import Any, TypeVar

from app.engine import (
    ACAnalysisResult,
    CanonicalNetlist,
    DCAnalysisResult,
    ElectricalGraph,
    ElectricalNode,
    SingularCircuitError,
    TransientAnalysisResult,
    ValidationResult,
    build_electrical_graph,
    generate_canonical_netlist,
    solve_ac,
    solve_dc,
    solve_transient,
    validate_circuit,
)
from app.schemas.api import DiagnosticItem, ReadinessResponse, ValidationResponse
from app.schemas.circuit import AnalysisConfig, AnalysisMode, CircuitDocument
from app.schemas.components import ComponentType
from app.verification import VerificationReport, verify_ac, verify_dc, verify_transient


def serialize_validation(val: ValidationResult) -> ValidationResponse:
    return ValidationResponse(
        circuit_id=val.circuit_id,
        is_valid=val.is_valid,
        readiness=ReadinessResponse(
            dc=val.readiness.dc,
            ac=val.readiness.ac,
            transient=val.readiness.transient,
        ),
        diagnostics=[
            DiagnosticItem(
                code=d.code,
                severity=d.severity.value,
                message=d.message,
                component_ids=list(d.component_ids),
                node_ids=list(d.node_ids),
                metadata=dict(d.metadata),
            )
            for d in val.diagnostics
        ],
    )


def _serialize_complex(z: complex) -> dict[str, float]:
    return {"real": z.real, "imag": z.imag}


_T = TypeVar("_T")


def _node_anchor(node: ElectricalNode, ground_component_ids: set[str]) -> str:
    """Return a stable anchor derived from terminals, never from the node ID.

    Anchor precedence:
    1. On a grounded node, the smallest terminal belonging to a ground component.
    2. Otherwise, the smallest component terminal.
    3. A terminal-free node uses its smallest junction ID.
    """
    if not node.terminals:
        return f"junction:{node.junction_ids[0]}"

    candidates = node.terminals
    if node.is_ground:
        ground_terminals = tuple(
            t for t in node.terminals if t.component_id in ground_component_ids
        )
        if ground_terminals:
            candidates = ground_terminals

    anchor_terminal = min(candidates)
    return f"terminal:{anchor_terminal.component_id}:{anchor_terminal.terminal_id}"


def _serialize_connectivity(
    circuit: CircuitDocument,
    graph: ElectricalGraph,
) -> dict[str, Any]:
    """Serialize deterministic terminal/junction-to-node connectivity."""
    ground_component_ids = {
        comp.id for comp in circuit.components if comp.type == ComponentType.GROUND
    }

    nodes: dict[str, Any] = {}
    terminal_nodes: dict[str, dict[str, str]] = {}
    junction_nodes: dict[str, str] = {}

    for node in graph.nodes.values():
        nodes[node.id] = {
            "id": node.id,
            "is_ground": node.is_ground,
            "anchor": _node_anchor(node, ground_component_ids),
            "terminals": [
                {"component_id": terminal.component_id, "terminal_id": terminal.terminal_id}
                for terminal in node.terminals
            ],
            "junction_ids": list(node.junction_ids),
        }
        for terminal in node.terminals:
            terminal_nodes.setdefault(terminal.component_id, {})[
                terminal.terminal_id
            ] = node.id
        for junction_id in node.junction_ids:
            junction_nodes[junction_id] = node.id

    return {
        "nodes": nodes,
        "terminal_nodes": terminal_nodes,
        "junction_nodes": junction_nodes,
    }


def _remap_node_keys(
    values: Mapping[int, _T],
    netlist: CanonicalNetlist,
) -> dict[str, _T]:
    """Re-key analysis-local integer node values by canonical electrical node ID."""
    node_id_by_index = {index: node_id for node_id, index in netlist.node_map.items()}
    remapped: dict[str, _T] = {}
    for node_index, value in values.items():
        node_id = node_id_by_index.get(node_index)
        if node_id is None:
            raise ValueError(
                f"Node index {node_index} is not present in the canonical netlist."
            )
        remapped[node_id] = value
    return remapped


def _serialize_dc(
    res: DCAnalysisResult,
    *,
    netlist: CanonicalNetlist,
    connectivity: dict[str, Any],
) -> dict[str, Any]:
    return {
        "circuit_id": res.circuit_id,
        "node_voltages": _remap_node_keys(res.node_voltages, netlist),
        "branch_currents": dict(res.branch_currents),
        "component_voltages": dict(res.component_voltages),
        "component_powers": dict(res.component_powers),
        "connectivity": connectivity,
    }


def _serialize_ac(
    res: ACAnalysisResult,
    *,
    netlist: CanonicalNetlist,
    connectivity: dict[str, Any],
) -> dict[str, Any]:
    node_voltages = _remap_node_keys(res.node_voltages, netlist)
    return {
        "circuit_id": res.circuit_id,
        "frequency_hz": res.frequency_hz,
        "omega_rad_s": res.omega_rad_s,
        "node_voltages": {
            node_id: _serialize_complex(value)
            for node_id, value in node_voltages.items()
        },
        "branch_currents": {k: _serialize_complex(v) for k, v in res.branch_currents.items()},
        "component_voltages": {k: _serialize_complex(v) for k, v in res.component_voltages.items()},
        "complex_powers": {k: _serialize_complex(v) for k, v in res.complex_powers.items()},
        "connectivity": connectivity,
    }


def _serialize_transient(
    res: TransientAnalysisResult,
    *,
    netlist: CanonicalNetlist,
    connectivity: dict[str, Any],
) -> dict[str, Any]:
    node_voltages = _remap_node_keys(res.node_voltages, netlist)
    return {
        "circuit_id": res.circuit_id,
        "t_stop_s": res.t_stop_s,
        "t_step_s": res.t_step_s,
        "time_points": list(res.time_points),
        "node_voltages": {node_id: list(values) for node_id, values in node_voltages.items()},
        "branch_currents": {k: list(v) for k, v in res.branch_currents.items()},
        "component_voltages": {k: list(v) for k, v in res.component_voltages.items()},
        "component_powers": {k: list(v) for k, v in res.component_powers.items()},
        "connectivity": connectivity,
    }


def _serialize_verification(rep: VerificationReport) -> dict[str, Any]:
    data = asdict(rep)
    data["mode"] = rep.mode.value
    data["status"] = rep.status.value
    for comp in data["comparisons"]:
        for key in ("mna_value", "spice_value"):
            if isinstance(comp[key], complex):
                comp[key] = _serialize_complex(comp[key])
    return data


def validate_circuit_document(circuit: CircuitDocument) -> ValidationResponse:
    graph = build_electrical_graph(circuit)
    val = validate_circuit(circuit, graph)
    return serialize_validation(val)


def run_simulation(
    circuit: CircuitDocument,
    *,
    analysis_override: AnalysisConfig | None = None,
    verify_with_ngspice: bool = False,
) -> tuple[AnalysisMode, dict[str, Any], dict[str, Any] | None]:
    """Execute deterministic MNA simulation and optional ngspice verification."""
    effective_analysis = analysis_override or circuit.analysis
    effective_circuit = (
        circuit.model_copy(update={"analysis": effective_analysis})
        if analysis_override is not None
        else circuit
    )

    graph = build_electrical_graph(effective_circuit)
    val = validate_circuit(effective_circuit, graph)
    if not val.is_valid:
        codes = ", ".join(d.code for d in val.errors)
        raise ValueError(f"Circuit validation failed: {codes}")

    netlist = generate_canonical_netlist(effective_circuit, graph, val)
    connectivity = _serialize_connectivity(effective_circuit, graph)
    mode = effective_analysis.mode

    if mode == AnalysisMode.DC:
        dc_res = solve_dc(netlist)
        result_dict = _serialize_dc(dc_res, netlist=netlist, connectivity=connectivity)
        ver_dict = (
            _serialize_verification(verify_dc(netlist, dc_res))
            if verify_with_ngspice
            else None
        )
        return mode, result_dict, ver_dict

    if mode == AnalysisMode.AC:
        ac_res = solve_ac(netlist, frequency_hz=effective_analysis.ac_frequency_hz)
        result_dict = _serialize_ac(ac_res, netlist=netlist, connectivity=connectivity)
        ver_dict = (
            _serialize_verification(verify_ac(netlist, ac_res))
            if verify_with_ngspice
            else None
        )
        return mode, result_dict, ver_dict

    if effective_analysis.t_stop_s is None or effective_analysis.t_step_s is None:
        raise ValueError("Transient analysis requires 't_stop_s' and 't_step_s'.")
    tr_res = solve_transient(
        netlist,
        t_stop_s=effective_analysis.t_stop_s,
        t_step_s=effective_analysis.t_step_s,
    )
    result_dict = _serialize_transient(tr_res, netlist=netlist, connectivity=connectivity)
    ver_dict = (
        _serialize_verification(verify_transient(netlist, tr_res))
        if verify_with_ngspice
        else None
    )
    return mode, result_dict, ver_dict
