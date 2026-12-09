"""Unit tests for deterministic electrical graph and connectivity reconstruction."""

import random
import pytest
from pydantic import ValidationError

from app.engine import TerminalKey, build_electrical_graph
from app.schemas import CircuitDocument


def _two_terms(cid: str) -> list[dict]:
    return [
        {"id": f"{cid}_1", "name": "1", "order": 0},
        {"id": f"{cid}_2", "name": "2", "order": 1},
    ]


def _term_ref(cid: str, tid: str) -> dict:
    return {"kind": "terminal", "component_id": cid, "terminal_id": tid}


def _junc_ref(jid: str) -> dict:
    return {"kind": "junction", "junction_id": jid}


def test_series_rc_connectivity() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "series_rc",
        "metadata": {"name": "Series RC"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "GND1_g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("C1", "C1_1")},
            {"id": "w3", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w5", "source": _term_ref("GND1", "GND1_g"), "target": _junc_ref("j0")},
        ],
    })
    graph = build_electrical_graph(doc)
    assert len(graph.nodes) == 3
    assert graph.ground_node_ids == ("n0",)
    assert graph.terminal_to_node[TerminalKey("GND1", "GND1_g")] == "n0"
    assert graph.terminal_to_node[TerminalKey("V1", "V1_2")] == "n0"
    assert graph.terminal_to_node[TerminalKey("C1", "C1_2")] == "n0"
    assert graph.junction_to_node["j0"] == "n0"
    assert graph.terminal_to_node[TerminalKey("V1", "V1_1")] == graph.terminal_to_node[TerminalKey("R1", "R1_1")]
    assert graph.terminal_to_node[TerminalKey("R1", "R1_2")] == graph.terminal_to_node[TerminalKey("C1", "C1_1")]


def test_parallel_rc_and_multi_wire_junction() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "parallel_rc",
        "metadata": {"name": "Parallel RC"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 10.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 500.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 2e-6}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "GND1_g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_top"}, {"id": "j_bot"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _junc_ref("j_top")},
            {"id": "w2", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j_top")},
            {"id": "w3", "source": _term_ref("C1", "C1_1"), "target": _junc_ref("j_top")},
            {"id": "w4", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_bot")},
            {"id": "w5", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_bot")},
            {"id": "w6", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j_bot")},
            {"id": "w7", "source": _term_ref("GND1", "GND1_g"), "target": _junc_ref("j_bot")},
        ],
    })
    graph = build_electrical_graph(doc)
    assert len(graph.nodes) == 2
    assert graph.ground_node_ids == ("n0",)
    assert graph.junction_to_node == {"j_bot": "n0", "j_top": "n1"}


def test_wheatstone_bridge_four_nodes() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "bridge",
        "metadata": {"name": "Wheatstone Bridge"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 10.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "R2", "designator": "R2", "type": "resistor", "parameters": {"resistance": 200.0}, "terminals": _two_terms("R2")},
            {"id": "R3", "designator": "R3", "type": "resistor", "parameters": {"resistance": 300.0}, "terminals": _two_terms("R3")},
            {"id": "R4", "designator": "R4", "type": "resistor", "parameters": {"resistance": 400.0}, "terminals": _two_terms("R4")},
            {"id": "R5", "designator": "R5", "type": "resistor", "parameters": {"resistance": 500.0}, "terminals": _two_terms("R5")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "GND1_g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_top"}, {"id": "j_left"}, {"id": "j_right"}, {"id": "j_bot"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _junc_ref("j_top")},
            {"id": "w2", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j_top")},
            {"id": "w3", "source": _term_ref("R2", "R2_1"), "target": _junc_ref("j_top")},
            {"id": "w4", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_left")},
            {"id": "w5", "source": _term_ref("R3", "R3_1"), "target": _junc_ref("j_left")},
            {"id": "w6", "source": _term_ref("R5", "R5_1"), "target": _junc_ref("j_left")},
            {"id": "w7", "source": _term_ref("R2", "R2_2"), "target": _junc_ref("j_right")},
            {"id": "w8", "source": _term_ref("R4", "R4_1"), "target": _junc_ref("j_right")},
            {"id": "w9", "source": _term_ref("R5", "R5_2"), "target": _junc_ref("j_right")},
            {"id": "w10", "source": _term_ref("R3", "R3_2"), "target": _junc_ref("j_bot")},
            {"id": "w11", "source": _term_ref("R4", "R4_2"), "target": _junc_ref("j_bot")},
            {"id": "w12", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_bot")},
            {"id": "w13", "source": _term_ref("GND1", "GND1_g"), "target": _junc_ref("j_bot")},
        ],
    })
    graph = build_electrical_graph(doc)
    assert len(graph.nodes) == 4
    assert graph.ground_node_ids == ("n0",)


def test_multiple_ground_symbols_resolve_to_same_global_ground_node() -> None:
    doc_connected = CircuitDocument.model_validate({
        "circuit_id": "gnd_conn",
        "metadata": {"name": "Connected Grounds"},
        "components": [
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g1", "name": "gnd", "order": 0}]},
            {"id": "GND2", "designator": "GND2", "type": "ground", "parameters": {}, "terminals": [{"id": "g2", "name": "gnd", "order": 0}]},
        ],
        "connections": [
            {"id": "w1", "source": _term_ref("GND1", "g1"), "target": _term_ref("GND2", "g2")},
        ],
    })
    g1 = build_electrical_graph(doc_connected)
    assert len(g1.nodes) == 1
    assert g1.ground_node_ids == ("n0",)

    doc_disconnected = CircuitDocument.model_validate({
        "circuit_id": "gnd_disc",
        "metadata": {"name": "Disconnected Grounds"},
        "components": [
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g1", "name": "gnd", "order": 0}]},
            {"id": "GND2", "designator": "GND2", "type": "ground", "parameters": {}, "terminals": [{"id": "g2", "name": "gnd", "order": 0}]},
        ],
    })
    g2 = build_electrical_graph(doc_disconnected)
    # Global EDA Ground: even without an explicit wire, all grounds map to the same node n0
    assert len(g2.nodes) == 1
    assert g2.ground_node_ids == ("n0",)
    assert g2.terminal_to_node[TerminalKey("GND1", "g1")] == "n0"
    assert g2.terminal_to_node[TerminalKey("GND2", "g2")] == "n0"


def test_unconnected_terminals_and_isolated_junctions_preserved() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "isolated",
        "metadata": {"name": "Isolated Elements"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
        ],
        "junctions": [{"id": "j_iso"}],
    })
    graph = build_electrical_graph(doc)
    assert len(graph.nodes) == 3
    assert graph.ground_node_ids == ()
    assert graph.junction_to_node["j_iso"] == "n2"


def test_deterministic_node_ids_across_reordered_inputs_and_visual_changes() -> None:
    components = [
        {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1"), "visual": {"position": {"x": 10, "y": 20}, "rotation": 0}},
        {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1"), "visual": {"position": {"x": 50, "y": 20}, "rotation": 90}},
        {"id": "L1", "designator": "L1", "type": "inductor", "parameters": {"inductance": 1e-3}, "terminals": _two_terms("L1")},
        {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
    ]
    junctions = [{"id": "j1", "position": {"x": 1, "y": 2}}, {"id": "j2", "position": {"x": 3, "y": 4}}]
    connections = [
        {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1"), "waypoints": [{"x": 20, "y": 30}]},
        {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j1")},
        {"id": "w3", "source": _term_ref("L1", "L1_1"), "target": _junc_ref("j1")},
        {"id": "w4", "source": _term_ref("L1", "L1_2"), "target": _junc_ref("j2")},
        {"id": "w5", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j2")},
        {"id": "w6", "source": _term_ref("GND1", "g"), "target": _junc_ref("j2")},
    ]

    baseline = build_electrical_graph(CircuitDocument.model_validate({
        "circuit_id": "order_test",
        "metadata": {"name": "Order Test"},
        "components": components,
        "junctions": junctions,
        "connections": connections,
    }))

    rng = random.Random(42)
    shuffled_components = list(components)
    shuffled_junctions = list(junctions)
    shuffled_connections = list(connections)
    rng.shuffle(shuffled_components)
    rng.shuffle(shuffled_junctions)
    rng.shuffle(shuffled_connections)
    shuffled_components[0] = {**shuffled_components[0], "visual": {"position": {"x": 999, "y": 999}, "rotation": 180}}

    reordered = build_electrical_graph(CircuitDocument.model_validate({
        "circuit_id": "order_test",
        "metadata": {"name": "Order Test"},
        "components": shuffled_components,
        "junctions": shuffled_junctions,
        "connections": shuffled_connections,
    }))

    assert reordered == baseline


def test_invalid_endpoint_rejected_by_schema_layer() -> None:
    with pytest.raises(ValidationError):
        CircuitDocument.model_validate({
            "circuit_id": "bad_ep",
            "metadata": {"name": "Bad Endpoint"},
            "components": [
                {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            ],
            "connections": [
                {"id": "w1", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("nonexistent")},
            ],
        })
