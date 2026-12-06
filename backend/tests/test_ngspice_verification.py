"""Unit and live integration tests for ngspice export, execution, parsing, and verification."""

import subprocess
import pytest

from app.engine import (
    build_electrical_graph,
    generate_canonical_netlist,
    solve_ac,
    solve_dc,
    solve_transient,
    validate_circuit,
)
from app.schemas import AnalysisMode, CircuitDocument
from app.verification import (
    NgspiceParseError,
    VerificationStatus,
    export_ngspice_netlist,
    is_ngspice_available,
    parse_ac_output,
    parse_dc_output,
    parse_transient_output,
    run_ngspice,
    verify_ac,
    verify_dc,
    verify_transient,
)


def _two_terms(cid: str) -> list[dict]:
    return [
        {"id": f"{cid}_1", "name": "1", "order": 0},
        {"id": f"{cid}_2", "name": "2", "order": 1},
    ]


def _term_ref(cid: str, tid: str) -> dict:
    return {"kind": "terminal", "component_id": cid, "terminal_id": tid}


def _junc_ref(jid: str) -> dict:
    return {"kind": "junction", "junction_id": jid}


def _make_netlist(payload: dict):
    doc = CircuitDocument.model_validate(payload)
    graph = build_electrical_graph(doc)
    val = validate_circuit(doc, graph)
    return generate_canonical_netlist(doc, graph, val)


def test_export_all_eight_types_and_modes() -> None:
    net = _make_netlist({
        "circuit_id": "exp_all",
        "metadata": {"name": "Export All"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6, "initial_voltage": 2.0}, "terminals": _two_terms("C1")},
            {"id": "L1", "designator": "L1", "type": "inductor", "parameters": {"inductance": 1e-3, "initial_current": 0.5}, "terminals": _two_terms("L1")},
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "I1", "designator": "I1", "type": "dc_current_source", "parameters": {"current": 0.1}, "terminals": _two_terms("I1")},
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": 60.0, "phase_deg": 30.0, "dc_offset": 1.0}, "terminals": _two_terms("VAC1")},
            {"id": "IAC1", "designator": "IAC1", "type": "ac_current_source", "parameters": {"amplitude": 2.0, "frequency": 60.0, "phase_deg": -45.0, "dc_offset": 0.2}, "terminals": _two_terms("IAC1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
    })
    dc_b = export_ngspice_netlist(net, mode=AnalysisMode.DC)
    assert "op\n" in dc_b.netlist_text

    ac_b = export_ngspice_netlist(net, mode=AnalysisMode.AC, frequency_hz=60.0)
    assert "AC 10 30" in ac_b.netlist_text
    assert "ac lin 1 60 60" in ac_b.netlist_text

    tr_b = export_ngspice_netlist(net, mode=AnalysisMode.TRANSIENT, t_stop_s=0.01, t_step_s=0.001)
    assert "IC=2" in tr_b.netlist_text
    assert "IC=0.5" in tr_b.netlist_text
    assert "SIN(1 10 60 0 0 30)" in tr_b.netlist_text
    assert "tran 0.001 0.01 uic" in tr_b.netlist_text


def test_parser_dc_ac_transient_and_malformed() -> None:
    net = _make_netlist({
        "circuit_id": "parse_rc",
        "metadata": {"name": "Parse RC"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 10.0}, "terminals": _two_terms("V1")},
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
    dc_b = export_ngspice_netlist(net, mode=AnalysisMode.DC)
    # vector_names: v(1), i(v_v1), @r_r1[i] -> 6 cols
    dc_text = "h1 h2 h3 h4 h5 h6\n1 10.0 1 -0.01 1 0.01\n"
    dc_res = parse_dc_output(dc_text, dc_b)
    assert dc_res.node_voltages[1] == 10.0
    assert dc_res.component_currents["V1"] == -0.01
    assert dc_res.component_currents["R1"] == 0.01

    ac_b = export_ngspice_netlist(net, mode=AnalysisMode.AC, frequency_hz=100.0)
    # vector_names: v(1), i(v_v1) -> 6 cols (3 per vec)
    ac_text = "f v1r v1i f ir ii\n100 10.0 0.0 100 -0.01 0.0\n"
    ac_res = parse_ac_output(ac_text, ac_b)
    assert ac_res.frequency_hz == 100.0
    assert ac_res.node_voltages[1] == 10.0 + 0j

    tr_b = export_ngspice_netlist(net, mode=AnalysisMode.TRANSIENT, t_stop_s=0.01, t_step_s=0.005)
    tr_text = "t v1 t iv1 t ir1\n0.0 10.0 0.0 -0.01 0.0 0.01\n0.005 10.0 0.005 -0.01 0.005 0.01\n"
    tr_res = parse_transient_output(tr_text, tr_b)
    assert tr_res.time_points == (0.0, 0.005)

    with pytest.raises(NgspiceParseError):
        parse_dc_output("only_header\n", dc_b)
    with pytest.raises(NgspiceParseError):
        parse_dc_output("h1 h2\n1 2 3\n", dc_b)


def test_runner_handles_missing_executable_and_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.verification.ngspice_runner.is_ngspice_available", lambda: False)
    res_unavail = run_ngspice("* empty\n.end\n")
    assert res_unavail.available is False
    assert res_unavail.succeeded is False

    monkeypatch.setattr("app.verification.ngspice_runner.is_ngspice_available", lambda: True)

    def _raise_timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired(cmd="ngspice", timeout=0.1)

    monkeypatch.setattr("app.verification.ngspice_runner.subprocess.run", _raise_timeout)
    res_to = run_ngspice("* empty\n.end\n", timeout_s=0.1)
    assert res_to.available is True
    assert res_to.timed_out is True
    assert res_to.succeeded is False


@pytest.mark.skipif(not is_ngspice_available(), reason="ngspice not installed in environment")
def test_live_ngspice_dc_ac_transient_verification() -> None:
    # 1. DC Voltage Divider
    dc_net = _make_netlist({
        "circuit_id": "live_dc",
        "metadata": {"name": "Live DC"},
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
    dc_rep = verify_dc(dc_net, solve_dc(dc_net))
    assert dc_rep.status == VerificationStatus.VERIFIED

    # 2. AC Series RC
    ac_net = _make_netlist({
        "circuit_id": "live_ac",
        "metadata": {"name": "Live AC"},
        "analysis": {"mode": "ac", "ac_frequency_hz": 100.0},
        "components": [
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": 100.0, "phase_deg": 0.0}, "terminals": _two_terms("VAC1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 1000.0}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("VAC1", "VAC1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("C1", "C1_1")},
            {"id": "w3", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j0")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    })
    ac_rep = verify_ac(ac_net, solve_ac(ac_net, frequency_hz=100.0))
    assert ac_rep.status == VerificationStatus.VERIFIED

    # 3. Transient RC Charging (dt = tau / 200)
    tr_net = _make_netlist({
        "circuit_id": "live_tr",
        "metadata": {"name": "Live Transient"},
        "analysis": {"mode": "transient", "t_stop_s": 2e-3, "t_step_s": 5e-6},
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
    })
    tr_rep = verify_transient(tr_net, solve_transient(tr_net, t_stop_s=2e-3, t_step_s=5e-6))
    assert tr_rep.status == VerificationStatus.VERIFIED
