"""Unit tests for canonical internal netlist generation."""

import random
import pytest

from app.engine import (
    build_electrical_graph,
    generate_canonical_netlist,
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


def _build_all(payload: dict):
    doc = CircuitDocument.model_validate(payload)
    graph = build_electrical_graph(doc)
    val = validate_circuit(doc, graph)
    return generate_canonical_netlist(doc, graph, val)


def test_series_rc_canonical_netlist() -> None:
    net = _build_all({
        "circuit_id": "rc_1",
        "metadata": {"name": "Series RC"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 10.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6, "initial_voltage": 2.0}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("C1", "C1_1")},
            {"id": "w3", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    })
    assert net.analysis_mode == AnalysisMode.DC
    assert net.ground_node_id == "n0"
    assert net.node_map["n0"] == 0
    assert len(net.elements) == 3

    by_id = {e.component_id: e for e in net.elements}
    assert by_id["V1"].nodes[1] == 0
    assert by_id["C1"].nodes[1] == 0
    assert by_id["C1"].parameters["initial_voltage"] == 2.0
    assert by_id["R1"].parameters["resistance"] == 1000.0


def test_all_eight_component_types_and_deep_immutability() -> None:
    net = _build_all({
        "circuit_id": "all_types",
        "metadata": {"name": "All Types"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6, "initial_voltage": 1.5}, "terminals": _two_terms("C1")},
            {"id": "L1", "designator": "L1", "type": "inductor", "parameters": {"inductance": 1e-3, "initial_current": 0.25}, "terminals": _two_terms("L1")},
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": -5.0}, "terminals": _two_terms("V1")},
            {"id": "I1", "designator": "I1", "type": "dc_current_source", "parameters": {"current": 0.1}, "terminals": _two_terms("I1")},
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": 60.0, "phase_deg": 30.0, "dc_offset": 1.0}, "terminals": _two_terms("VAC1")},
            {"id": "IAC1", "designator": "IAC1", "type": "ac_current_source", "parameters": {"amplitude": 2.0, "frequency": 1000.0, "phase_deg": -45.0, "dc_offset": 0.5}, "terminals": _two_terms("IAC1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
    })
    assert len(net.elements) == 7
    assert all(e.component_type != ComponentType.GROUND for e in net.elements)

    with pytest.raises(TypeError):
        net.node_map["n0"] = 99  # type: ignore[index]
    with pytest.raises(TypeError):
        net.elements[0].parameters["x"] = 1.0  # type: ignore[index]


def test_multiple_disconnected_grounds_merged_into_global_ground() -> None:
    net = _build_all({
        "circuit_id": "two_gnds",
        "metadata": {"name": "Two Disconnected Grounds"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g1", "name": "gnd", "order": 0}]},
            {"id": "GND2", "designator": "GND2", "type": "ground", "parameters": {}, "terminals": [{"id": "g2", "name": "gnd", "order": 0}]},
        ],
        "connections": [
            {"id": "w1", "source": _term_ref("R1", "R1_1"), "target": _term_ref("GND1", "g1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("GND2", "g2")},
        ],
    })
    # Both grounds resolve to node 0 (both terminals of R1 connect to reference ground)
    assert net.ground_node_id == "n0"
    assert net.node_map["n0"] == 0
    assert net.elements[0].nodes == (0, 0)


def test_ungrounded_circuit_numbers_from_one() -> None:
    net = _build_all({
        "circuit_id": "ungrounded",
        "metadata": {"name": "Ungrounded"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
        ],
    })
    assert net.ground_node_id is None
    assert set(net.node_map.values()) == {1, 2}


def test_invalid_validation_raises_value_error() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "short_v",
        "metadata": {"name": "Shorted V"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
        ],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("V1", "V1_2")},
        ],
    })
    graph = build_electrical_graph(doc)
    val = validate_circuit(doc, graph)
    with pytest.raises(ValueError, match="VOLTAGE_SOURCE_SHORT_CIRCUIT"):
        generate_canonical_netlist(doc, graph, val)


def test_determinism_across_reordered_inputs() -> None:
    components = [
        {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1"), "visual": {"position": {"x": 10, "y": 20}, "rotation": 0}},
        {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
        {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
    ]
    connections = [
        {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1"), "waypoints": [{"x": 1, "y": 2}]},
        {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("GND1", "g")},
        {"id": "w3", "source": _term_ref("V1", "V1_2"), "target": _term_ref("GND1", "g")},
    ]
    base = _build_all({
        "circuit_id": "det_net",
        "metadata": {"name": "Det"},
        "components": components,
        "connections": connections,
    })

    rng = random.Random(7)
    shuf_c = list(components)
    shuf_w = list(connections)
    rng.shuffle(shuf_c)
    rng.shuffle(shuf_w)
    reordered = _build_all({
        "circuit_id": "det_net",
        "metadata": {"name": "Det"},
        "components": shuf_c,
        "connections": shuf_w,
    })
    assert reordered == base
