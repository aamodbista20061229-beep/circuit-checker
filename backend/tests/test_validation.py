"""Unit tests for deterministic circuit validation and diagnostics."""

from app.engine import DiagnosticSeverity, build_electrical_graph, validate_circuit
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


def test_valid_grounded_series_rc() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "valid_rc",
        "metadata": {"name": "Valid RC"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6}, "terminals": _two_terms("C1")},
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
    graph = build_electrical_graph(doc)
    res = validate_circuit(doc, graph)
    assert res.is_valid is True
    assert res.diagnostics == ()
    assert res.readiness.dc is True
    assert res.readiness.ac is True
    assert res.readiness.transient is True


def test_passive_circuit_is_structurally_ready_with_info_diagnostic() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "passive_rc",
        "metadata": {"name": "Passive RC"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("R1", "R1_1"), "target": _term_ref("C1", "C1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    })
    res = validate_circuit(doc, build_electrical_graph(doc))
    assert res.is_valid is True
    assert res.readiness.dc is True
    assert res.readiness.ac is True
    assert res.readiness.transient is True
    assert [d.code for d in res.info] == ["NO_INDEPENDENT_SOURCE"]


def test_missing_ground_and_unconnected_terminal_and_isolated_junction() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "open_and_ungrounded",
        "metadata": {"name": "Open and Ungrounded"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
        ],
        "junctions": [{"id": "j_open"}, {"id": "j_iso"}],
        "connections": [
            {"id": "w1", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j_open")},
        ],
    })
    res = validate_circuit(doc, build_electrical_graph(doc))
    assert res.is_valid is True
    codes = [d.code for d in res.diagnostics]
    assert "MISSING_GROUND" in codes
    assert "UNCONNECTED_TERMINAL" in codes
    assert "ISOLATED_JUNCTION" in codes


def test_disconnected_and_floating_subcircuits() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "two_subs",
        "metadata": {"name": "Two Subcircuits"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "R2", "designator": "R2", "type": "resistor", "parameters": {"resistance": 200.0}, "terminals": _two_terms("R2")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "connections": [
            {"id": "w1", "source": _term_ref("R1", "R1_1"), "target": _term_ref("GND1", "g")},
        ],
    })
    res = validate_circuit(doc, build_electrical_graph(doc))
    codes = [d.code for d in res.warnings]
    assert "DISCONNECTED_SUBCIRCUIT" in codes
    assert "FLOATING_SUBCIRCUIT" in codes


def test_connected_circuit_with_single_unconnected_terminal_is_valid_warning() -> None:
    """A grounded circuit with an open resistor branch produces UNCONNECTED_TERMINAL warning but is valid."""
    doc = CircuitDocument.model_validate({
        "circuit_id": "open_branch_grounded",
        "metadata": {"name": "Open Branch Grounded"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("V1", "V1_2"), "target": _term_ref("GND1", "g")},
        ],
    })
    res = validate_circuit(doc, build_electrical_graph(doc))
    assert res.is_valid is True
    assert len(res.errors) == 0
    assert "UNCONNECTED_TERMINAL" in [d.code for d in res.warnings]
    assert res.readiness.dc is True


def test_shorted_voltage_source_blocks_all_modes() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "short_v",
        "metadata": {"name": "Shorted V"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _junc_ref("j0")},
            {"id": "w2", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    })
    res = validate_circuit(doc, build_electrical_graph(doc))
    assert res.is_valid is False
    assert res.errors[0].code == "VOLTAGE_SOURCE_SHORT_CIRCUIT"
    assert res.readiness.dc is False
    assert res.readiness.ac is False
    assert res.readiness.transient is False


def test_mode_independent_voltage_source_compatibility() -> None:
    # V1 (5V DC) || VAC1 (amp=10V, dc_offset=5V)
    # Valid for DC (both 5V DC), conflicting for AC and Transient!
    doc = CircuitDocument.model_validate({
        "circuit_id": "dc_ok_ac_bad",
        "metadata": {"name": "DC OK AC Bad"},
        "analysis": {"mode": "dc"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": 60.0, "dc_offset": 5.0}, "terminals": _two_terms("VAC1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_top"}, {"id": "j_bot"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _junc_ref("j_top")},
            {"id": "w2", "source": _term_ref("VAC1", "VAC1_1"), "target": _junc_ref("j_top")},
            {"id": "w3", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_bot")},
            {"id": "w4", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j_bot")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_bot")},
        ],
    })
    res = validate_circuit(doc, build_electrical_graph(doc))
    assert res.is_valid is True
    assert res.readiness.dc is True
    assert res.readiness.ac is False
    assert res.readiness.transient is False


def test_zero_amplitude_ac_source_compatible_with_dc_in_transient() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "zero_amp_ac",
        "metadata": {"name": "Zero Amp AC"},
        "analysis": {"mode": "transient", "t_stop_s": 0.1, "t_step_s": 0.001},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 0.0, "frequency": 120.0, "phase_deg": 45.0, "dc_offset": 5.0}, "terminals": _two_terms("VAC1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_top"}, {"id": "j_bot"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _junc_ref("j_top")},
            {"id": "w2", "source": _term_ref("VAC1", "VAC1_1"), "target": _junc_ref("j_top")},
            {"id": "w3", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_bot")},
            {"id": "w4", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j_bot")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_bot")},
        ],
    })
    res = validate_circuit(doc, build_electrical_graph(doc))
    assert res.is_valid is True
    assert res.readiness.dc is True
    assert res.readiness.ac is True
    assert res.readiness.transient is True


def test_opposite_polarity_negated_dc_sources_compatible() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "opp_pol",
        "metadata": {"name": "Opposite Polarity"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "V2", "designator": "V2", "type": "dc_voltage_source", "parameters": {"voltage": -5.0}, "terminals": _two_terms("V2")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_top"}, {"id": "j_bot"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _junc_ref("j_top")},
            {"id": "w2", "source": _term_ref("V2", "V2_2"), "target": _junc_ref("j_top")},
            {"id": "w3", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_bot")},
            {"id": "w4", "source": _term_ref("V2", "V2_1"), "target": _junc_ref("j_bot")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_bot")},
        ],
    })
    res = validate_circuit(doc, build_electrical_graph(doc))
    assert res.is_valid is True
    assert res.errors == ()


def test_determinism_and_non_mutation() -> None:
    doc = CircuitDocument.model_validate({
        "circuit_id": "det_1",
        "metadata": {"name": "Determinism"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
        ],
    })
    graph = build_electrical_graph(doc)
    r1 = validate_circuit(doc, graph)
    r2 = validate_circuit(doc, graph)
    assert r1 == r2
    assert r1.diagnostics[0].severity == DiagnosticSeverity.WARNING
