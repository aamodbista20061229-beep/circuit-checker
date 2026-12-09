"""Tests for the simulation connectivity/measurement data contract."""

import math

from app.engine import build_electrical_graph
from app.schemas import AnalysisMode, CircuitDocument
from app.services.simulation_service import _serialize_connectivity, run_simulation


def _two_terms(cid: str) -> list[dict]:
    return [
        {"id": f"{cid}_1", "name": "1", "order": 0},
        {"id": f"{cid}_2", "name": "2", "order": 1},
    ]


def _term_ref(cid: str, tid: str) -> dict:
    return {"kind": "terminal", "component_id": cid, "terminal_id": tid}


def _junc_ref(jid: str) -> dict:
    return {"kind": "junction", "junction_id": jid}


def _rc_circuit(analysis: dict | None = None) -> dict:
    return {
        "schema_version": "1.0",
        "circuit_id": "rc_contract",
        "metadata": {"name": "RC Contract"},
        "analysis": analysis or {"mode": "dc"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 10.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6, "initial_voltage": 0.0}, "terminals": _two_terms("C1")},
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
    }


def test_dc_result_connectivity_is_complete_and_node_voltages_are_rekeyed() -> None:
    doc = CircuitDocument.model_validate(_rc_circuit())
    mode, result, verification = run_simulation(doc)

    assert mode == AnalysisMode.DC
    assert verification is None
    connectivity = result["connectivity"]
    node_ids = set(connectivity["nodes"])
    assert set(result["node_voltages"]) == node_ids

    expected_terminals = {
        (comp.id, terminal.id)
        for comp in doc.components
        for terminal in comp.terminals
    }
    mapped_terminals = {
        (component_id, terminal_id)
        for component_id, terms in connectivity["terminal_nodes"].items()
        for terminal_id in terms
    }
    assert mapped_terminals == expected_terminals

    expected_junctions = {junction.id for junction in doc.junctions}
    assert set(connectivity["junction_nodes"]) == expected_junctions

    for node_id, node in connectivity["nodes"].items():
        assert node["id"] == node_id
        for terminal in node["terminals"]:
            assert (
                connectivity["terminal_nodes"][terminal["component_id"]][
                    terminal["terminal_id"]
                ]
                == node_id
            )
        for junction_id in node["junction_ids"]:
            assert connectivity["junction_nodes"][junction_id] == node_id

    ground_nodes = [node for node in connectivity["nodes"].values() if node["is_ground"]]
    assert len(ground_nodes) == 1
    ground = ground_nodes[0]
    assert ground["anchor"] == "terminal:GND1:g"
    assert result["node_voltages"][ground["id"]] == 0.0

    # Node voltages are keyed by electrical node ID, not solver index.
    source_node = connectivity["terminal_nodes"]["V1"]["V1_1"]
    assert source_node in result["node_voltages"]
    assert math.isclose(result["node_voltages"][source_node], 10.0)

    # Component result keys remain unchanged.
    assert "R1" in result["branch_currents"]
    assert "GND1" not in result["branch_currents"]


def test_connectivity_anchors_prefer_ground_terminals_and_smallest_ids() -> None:
    doc = CircuitDocument.model_validate({
        "schema_version": "1.0",
        "circuit_id": "anchors",
        "metadata": {"name": "Anchors"},
        "analysis": {"mode": "dc"},
        "components": [
            {"id": "A1", "designator": "A1", "type": "resistor", "parameters": {"resistance": 1.0}, "terminals": _two_terms("A1")},
            {"id": "GND2", "designator": "GND2", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_b"}, {"id": "j_a"}],
        "connections": [
            {"id": "w1", "source": _term_ref("A1", "A1_1"), "target": _term_ref("GND2", "g")},
            {"id": "w2", "source": _term_ref("GND2", "g"), "target": _term_ref("GND1", "g")},
            {"id": "w3", "source": _junc_ref("j_b"), "target": _junc_ref("j_a")},
        ],
    })
    connectivity = _serialize_connectivity(doc, build_electrical_graph(doc))
    nodes = connectivity["nodes"]

    grounded = next(node for node in nodes.values() if node["is_ground"])
    # A1:A1_1 sorts before GND ids, but the ground-component anchor wins.
    assert {t["component_id"] for t in grounded["terminals"]} >= {"A1", "GND1", "GND2"}
    assert grounded["anchor"] == "terminal:GND1:g"

    junction_only = next(node for node in nodes.values() if not node["terminals"])
    assert junction_only["anchor"] == "junction:j_a"

    non_ground = next(
        node
        for node in nodes.values()
        if node["terminals"] and not node["is_ground"]
    )
    assert non_ground["anchor"] == "terminal:A1:A1_2"


def test_ac_and_transient_results_include_the_same_contract() -> None:
    ac_doc = CircuitDocument.model_validate({
        "circuit_id": "ac_contract",
        "metadata": {"name": "AC Contract"},
        "analysis": {"mode": "ac", "ac_frequency_hz": 1000.0},
        "components": [
            {"id": "V1", "designator": "V1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": 1000.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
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
    ac_mode, ac_result, _ = run_simulation(ac_doc)
    assert ac_mode == AnalysisMode.AC
    assert set(ac_result["node_voltages"]) == set(ac_result["connectivity"]["nodes"])
    for value in ac_result["node_voltages"].values():
        assert set(value) == {"real", "imag"}
        assert math.isfinite(value["real"])
        assert math.isfinite(value["imag"])

    transient_doc = CircuitDocument.model_validate(
        _rc_circuit(analysis={"mode": "transient", "t_stop_s": 0.002, "t_step_s": 0.0005})
    )
    tr_mode, tr_result, _ = run_simulation(transient_doc)
    assert tr_mode == AnalysisMode.TRANSIENT
    assert set(tr_result["node_voltages"]) == set(tr_result["connectivity"]["nodes"])
    time_points = tr_result["time_points"]
    for waveform in tr_result["node_voltages"].values():
        assert len(waveform) == len(time_points)
    assert math.isclose(time_points[-1], 0.002)


def test_connectivity_and_rekeyed_nodes_are_deterministic() -> None:
    doc = CircuitDocument.model_validate(_rc_circuit())
    first = run_simulation(doc)[1]
    second = run_simulation(doc)[1]

    assert first["connectivity"] == second["connectivity"]
    assert first["node_voltages"] == second["node_voltages"]
    assert list(first["connectivity"]["nodes"]) == list(second["connectivity"]["nodes"])


def test_simulation_with_multiple_disconnected_grounds_global_eda() -> None:
    """Verify that multiple Ground symbols without explicit wire connecting them
    share global EDA ground (0V) across DC, AC, and Transient simulations."""
    # Circuit: V1 connects to R1 at top. V1 negative terminal connects to GND1.
    # R1 other terminal connects to GND2. No explicit wire connects GND1 and GND2.
    circuit_data = {
        "schema_version": "1.0",
        "circuit_id": "multi_gnd_sim",
        "metadata": {"name": "Multi Ground Simulation"},
        "analysis": {"mode": "dc"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 12.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g1", "name": "gnd", "order": 0}]},
            {"id": "GND2", "designator": "GND2", "type": "ground", "parameters": {}, "terminals": [{"id": "g2", "name": "gnd", "order": 0}]},
        ],
        "junctions": [],
        "connections": [
            # Top wire: V1_1 to R1_1
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            # V1 negative to GND1
            {"id": "w2", "source": _term_ref("V1", "V1_2"), "target": _term_ref("GND1", "g1")},
            # R1 other terminal to GND2
            {"id": "w3", "source": _term_ref("R1", "R1_2"), "target": _term_ref("GND2", "g2")},
        ],
    }

    # 1. DC Simulation
    dc_doc = CircuitDocument.model_validate(circuit_data)
    mode, result, _ = run_simulation(dc_doc)
    assert mode == AnalysisMode.DC
    # Both ground terminals must resolve to the reference node (node 0 / 0V)
    conn = result["connectivity"]
    gnd1_node = conn["terminal_nodes"]["GND1"]["g1"]
    gnd2_node = conn["terminal_nodes"]["GND2"]["g2"]
    assert gnd1_node == gnd2_node
    assert math.isclose(result["node_voltages"][gnd1_node], 0.0, abs_tol=1e-9)

    # V1_1 / R1_1 should have 12.0 V
    v_top_node = conn["terminal_nodes"]["V1"]["V1_1"]
    assert math.isclose(result["node_voltages"][v_top_node], 12.0, abs_tol=1e-6)

    # 2. AC Simulation with multiple grounds
    ac_circuit = dict(circuit_data)
    ac_circuit["components"] = [
        {"id": "V1", "designator": "V1", "type": "ac_voltage_source", "parameters": {"amplitude": 5.0, "frequency": 1000.0, "phase_deg": 0.0}, "terminals": _two_terms("V1")},
        {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
        {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g1", "name": "gnd", "order": 0}]},
        {"id": "GND2", "designator": "GND2", "type": "ground", "parameters": {}, "terminals": [{"id": "g2", "name": "gnd", "order": 0}]},
    ]
    ac_circuit["analysis"] = {"mode": "ac", "ac_frequency_hz": 1000.0}
    ac_doc = CircuitDocument.model_validate(ac_circuit)
    ac_mode, ac_result, _ = run_simulation(ac_doc)
    assert ac_mode == AnalysisMode.AC
    assert ac_result["node_voltages"][gnd1_node]["real"] == 0.0
    assert ac_result["node_voltages"][gnd1_node]["imag"] == 0.0

    # 3. Transient Simulation with multiple grounds
    tr_circuit = dict(circuit_data)
    tr_circuit["analysis"] = {"mode": "transient", "t_stop_s": 0.001, "t_step_s": 0.0001}
    tr_doc = CircuitDocument.model_validate(tr_circuit)
    tr_mode, tr_result, _ = run_simulation(tr_doc)
    assert tr_mode == AnalysisMode.TRANSIENT
    for v in tr_result["node_voltages"][gnd1_node]:
        assert math.isclose(v, 0.0, abs_tol=1e-9)

