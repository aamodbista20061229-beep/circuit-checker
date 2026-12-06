"""Unit tests for MNA foundation and DC operating-point analysis."""

from types import MappingProxyType
import math
import pytest

from app.engine import (
    CanonicalNetlist,
    NetlistElement,
    SingularCircuitError,
    build_electrical_graph,
    generate_canonical_netlist,
    solve_dc,
    solve_linear_system,
    validate_circuit,
)
from app.schemas import AnalysisMode, CircuitDocument, ComponentType


def _two_terms(cid: str) -> list[dict]:
    return [
        {"id": f"{cid}_1", "name": "1", "order": 0},
        {"id": f"{cid}_2", "name": "2", "order": 1},
    ]


def _term_ref(cid: str, tid: str) -> dict:
    return {"kind": "terminal", "component_id": cid, "terminal_id": tid}


def _junc_ref(jid: str) -> dict:
    return {"kind": "junction", "junction_id": jid}


def _run_dc(payload: dict):
    doc = CircuitDocument.model_validate(payload)
    graph = build_electrical_graph(doc)
    val = validate_circuit(doc, graph)
    net = generate_canonical_netlist(doc, graph, val)
    return net, solve_dc(net)


def test_voltage_divider_passive_sign_and_power_conservation() -> None:
    net, res = _run_dc({
        "circuit_id": "vdiv",
        "metadata": {"name": "Voltage Divider"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 10.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
            {"id": "R2", "designator": "R2", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R2")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_gnd"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("R2", "R2_1")},
            {"id": "w3", "source": _term_ref("R2", "R2_2"), "target": _junc_ref("j_gnd")},
            {"id": "w4", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_gnd")},
        ],
    })
    assert res.node_voltages[0] == 0.0
    assert math.isclose(res.component_voltages["V1"], 10.0)
    assert math.isclose(res.component_voltages["R1"], 5.0)
    assert math.isclose(res.component_voltages["R2"], 5.0)
    assert math.isclose(res.branch_currents["R1"], 0.005)
    assert math.isclose(res.branch_currents["R2"], 0.005)
    assert math.isclose(res.branch_currents["V1"], -0.005)
    assert math.isclose(res.component_powers["R1"], 0.025)
    assert math.isclose(res.component_powers["R2"], 0.025)
    assert math.isclose(res.component_powers["V1"], -0.050)
    assert math.isclose(sum(res.component_powers.values()), 0.0, abs_tol=1e-12)
    assert "GND1" not in res.branch_currents


def test_current_source_and_resistor_sign_convention() -> None:
    # I1 = 3A entering node 0 (GND) and leaving into R1's node 1 -> V(n1) = +6V
    _, res = _run_dc({
        "circuit_id": "isrc",
        "metadata": {"name": "Current Source + Resistor"},
        "components": [
            {"id": "I1", "designator": "I1", "type": "dc_current_source", "parameters": {"current": 3.0}, "terminals": _two_terms("I1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 2.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_top"}, {"id": "j_bot"}],
        "connections": [
            {"id": "w1", "source": _term_ref("I1", "I1_1"), "target": _junc_ref("j_bot")},
            {"id": "w2", "source": _term_ref("I1", "I1_2"), "target": _junc_ref("j_top")},
            {"id": "w3", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j_top")},
            {"id": "w4", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_bot")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_bot")},
        ],
    })
    assert math.isclose(res.component_voltages["R1"], 6.0)
    assert math.isclose(res.branch_currents["R1"], 3.0)
    assert math.isclose(res.component_powers["R1"], 18.0)
    assert math.isclose(res.component_voltages["I1"], -6.0)
    assert math.isclose(res.branch_currents["I1"], 3.0)
    assert math.isclose(res.component_powers["I1"], -18.0)
    assert math.isclose(sum(res.component_powers.values()), 0.0, abs_tol=1e-12)


def test_dc_capacitor_open_and_inductor_short() -> None:
    _, res = _run_dc({
        "circuit_id": "rlc_dc",
        "metadata": {"name": "RLC DC"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 12.0}, "terminals": _two_terms("V1")},
            {"id": "L1", "designator": "L1", "type": "inductor", "parameters": {"inductance": 1e-3}, "terminals": _two_terms("L1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 4.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_mid"}, {"id": "j_gnd"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("L1", "L1_1")},
            {"id": "w2", "source": _term_ref("L1", "L1_2"), "target": _junc_ref("j_mid")},
            {"id": "w3", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j_mid")},
            {"id": "w4", "source": _term_ref("C1", "C1_1"), "target": _junc_ref("j_mid")},
            {"id": "w5", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w6", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w7", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w8", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_gnd")},
        ],
    })
    assert math.isclose(res.component_voltages["L1"], 0.0, abs_tol=1e-12)
    assert math.isclose(res.branch_currents["L1"], 3.0)
    assert math.isclose(res.branch_currents["C1"], 0.0)
    assert math.isclose(res.component_voltages["C1"], 12.0)


def test_ungrounded_and_floating_raise_singular_error() -> None:
    with pytest.raises(SingularCircuitError, match="no ground reference"):
        _run_dc({
            "circuit_id": "no_gnd",
            "metadata": {"name": "No Ground"},
            "components": [
                {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            ],
        })

    with pytest.raises(SingularCircuitError):
        _run_dc({
            "circuit_id": "floating",
            "metadata": {"name": "Floating Subcircuit"},
            "components": [
                {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
                {"id": "R2", "designator": "R2", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R2")},
                {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
            ],
            "connections": [
                {"id": "w1", "source": _term_ref("R1", "R1_1"), "target": _term_ref("GND1", "g")},
                {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("GND1", "g")},
            ],
        })


def test_result_immutability() -> None:
    _, res = _run_dc({
        "circuit_id": "imm",
        "metadata": {"name": "Immutable"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    })
    with pytest.raises(TypeError):
        res.node_voltages[1] = 0.0  # type: ignore[index]
    with pytest.raises(TypeError):
        res.branch_currents["R1"] = 0.0  # type: ignore[index]


def test_contradictory_parallel_voltage_sources_raise_singular_error() -> None:
    netlist = CanonicalNetlist(
        circuit_id="contradictory_v",
        analysis_mode=AnalysisMode.DC,
        node_map=MappingProxyType({"n0": 0, "n1": 1}),
        ground_node_id="n0",
        elements=(
            NetlistElement(
                component_id="V1",
                designator="V1",
                component_type=ComponentType.DC_VOLTAGE_SOURCE,
                nodes=(1, 0),
                parameters=MappingProxyType({"voltage": 5.0}),
            ),
            NetlistElement(
                component_id="V2",
                designator="V2",
                component_type=ComponentType.DC_VOLTAGE_SOURCE,
                nodes=(1, 0),
                parameters=MappingProxyType({"voltage": 10.0}),
            ),
        ),
    )
    with pytest.raises(SingularCircuitError):
        solve_dc(netlist)


def test_scaled_partial_pivoting_row_swap() -> None:
    sol = solve_linear_system([[0.0, 2.0], [1.0, 3.0]], [4.0, 5.0])
    assert math.isclose(sol[0], -1.0)
    assert math.isclose(sol[1], 2.0)
