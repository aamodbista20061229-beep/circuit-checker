"""Unit tests for AC steady-state phasor analysis."""

from types import MappingProxyType
import cmath
import math
import pytest

from app.engine import (
    CanonicalNetlist,
    NetlistElement,
    SingularCircuitError,
    build_electrical_graph,
    generate_canonical_netlist,
    solve_ac,
    solve_complex_linear_system,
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


def _run_ac(payload: dict, frequency_hz: float | None = None):
    doc = CircuitDocument.model_validate(payload)
    graph = build_electrical_graph(doc)
    val = validate_circuit(doc, graph)
    net = generate_canonical_netlist(doc, graph, val)
    return net, solve_ac(net, frequency_hz=frequency_hz)


def test_purely_resistive_ac_circuit() -> None:
    _, res = _run_ac({
        "circuit_id": "ac_res",
        "metadata": {"name": "AC Resistive"},
        "analysis": {"mode": "ac", "ac_frequency_hz": 60.0},
        "components": [
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": 60.0}, "terminals": _two_terms("VAC1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 50.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("VAC1", "VAC1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    })
    assert math.isclose(res.frequency_hz, 60.0)
    assert cmath.isclose(res.component_voltages["R1"], 10.0 + 0j)
    assert cmath.isclose(res.branch_currents["R1"], 0.2 + 0j)
    assert cmath.isclose(res.complex_powers["R1"], 1.0 + 0j)
    assert cmath.isclose(sum(res.complex_powers.values()), 0j, abs_tol=1e-12)


def test_series_rc_ac_magnitude_phase_and_power() -> None:
    # f = 1 / (2*pi*R*C) => |X_C| = R => |V_C| = V_peak / sqrt(2), phase = -45 deg
    r = 1000.0
    c = 1e-6
    f = 1.0 / (2.0 * math.pi * r * c)
    _, res = _run_ac({
        "circuit_id": "ac_rc",
        "metadata": {"name": "AC RC"},
        "analysis": {"mode": "ac", "ac_frequency_hz": f},
        "components": [
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": f}, "terminals": _two_terms("VAC1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": r}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": c}, "terminals": _two_terms("C1")},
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
    vc = res.component_voltages["C1"]
    assert math.isclose(abs(vc), 10.0 / math.sqrt(2.0), rel_tol=1e-9)
    assert math.isclose(math.degrees(cmath.phase(vc)), -45.0, rel_tol=1e-9)
    assert res.complex_powers["C1"].real == pytest.approx(0.0, abs=1e-12)
    assert res.complex_powers["C1"].imag < 0.0  # Capacitive reactive power Q < 0
    assert cmath.isclose(sum(res.complex_powers.values()), 0j, abs_tol=1e-12)


def test_series_rlc_at_resonance() -> None:
    l = 1e-3
    c = 1e-6
    f0 = 1.0 / (2.0 * math.pi * math.sqrt(l * c))
    _, res = _run_ac({
        "circuit_id": "ac_rlc_res",
        "metadata": {"name": "AC RLC Resonance"},
        "analysis": {"mode": "ac", "ac_frequency_hz": f0},
        "components": [
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": f0}, "terminals": _two_terms("VAC1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 10.0}, "terminals": _two_terms("R1")},
            {"id": "L1", "designator": "L1", "type": "inductor", "parameters": {"inductance": l}, "terminals": _two_terms("L1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": c}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("VAC1", "VAC1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("L1", "L1_1")},
            {"id": "w3", "source": _term_ref("L1", "L1_2"), "target": _term_ref("C1", "C1_1")},
            {"id": "w4", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j0")},
            {"id": "w5", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j0")},
            {"id": "w6", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    })
    assert cmath.isclose(res.branch_currents["R1"], 1.0 + 0j, rel_tol=1e-9, abs_tol=1e-9)
    assert res.complex_powers["L1"].imag > 0.0  # Inductive reactive power Q > 0
    assert math.isclose(res.complex_powers["VAC1"].imag, 0.0, abs_tol=1e-9)


def test_parallel_rlc_with_phase_shifted_ac_current_source() -> None:
    _, res = _run_ac({
        "circuit_id": "ac_par_i",
        "metadata": {"name": "Parallel AC Current"},
        "analysis": {"mode": "ac", "ac_frequency_hz": 1000.0},
        "components": [
            {"id": "IAC1", "designator": "IAC1", "type": "ac_current_source", "parameters": {"amplitude": 2.0, "frequency": 1000.0, "phase_deg": 30.0}, "terminals": _two_terms("IAC1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_top"}, {"id": "j_bot"}],
        "connections": [
            {"id": "w1", "source": _term_ref("IAC1", "IAC1_1"), "target": _junc_ref("j_bot")},
            {"id": "w2", "source": _term_ref("IAC1", "IAC1_2"), "target": _junc_ref("j_top")},
            {"id": "w3", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j_top")},
            {"id": "w4", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_bot")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_bot")},
        ],
    })
    expected_v = cmath.rect(200.0, math.radians(30.0))
    assert cmath.isclose(res.component_voltages["R1"], expected_v, rel_tol=1e-9)
    assert cmath.isclose(sum(res.complex_powers.values()), 0j, abs_tol=1e-12)


def test_frequency_validation_and_singular_errors() -> None:
    base_payload = {
        "circuit_id": "freq_err",
        "metadata": {"name": "Freq Err"},
        "components": [
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 5.0, "frequency": 60.0}, "terminals": _two_terms("VAC1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("VAC1", "VAC1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }
    with pytest.raises(ValueError, match="does not match"):
        _run_ac(base_payload, frequency_hz=50.0)

    with pytest.raises(ValueError, match="finite positive"):
        _run_ac(base_payload, frequency_hz=0.0)

    with pytest.raises(SingularCircuitError):
        _run_ac({
            "circuit_id": "ac_no_gnd",
            "metadata": {"name": "No Ground"},
            "components": [
                {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            ],
        }, frequency_hz=60.0)


def test_dc_voltage_and_current_sources_in_ac_analysis() -> None:
    # VAC1 (10V) -> R1 (50 ohm) -> V_dc (5V DC, acts as 0V AC short) -> GND
    # I_dc (3A DC, contributes 0j AC) in parallel with R1
    _, res = _run_ac({
        "circuit_id": "ac_with_dc_sources",
        "metadata": {"name": "AC with DC Sources"},
        "analysis": {"mode": "ac", "ac_frequency_hz": 60.0},
        "components": [
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": 60.0}, "terminals": _two_terms("VAC1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 50.0}, "terminals": _two_terms("R1")},
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
            {"id": "I1", "designator": "I1", "type": "dc_current_source", "parameters": {"current": 3.0}, "terminals": _two_terms("I1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_top"}, {"id": "j_mid"}, {"id": "j_gnd"}],
        "connections": [
            {"id": "w1", "source": _term_ref("VAC1", "VAC1_1"), "target": _junc_ref("j_top")},
            {"id": "w2", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j_top")},
            {"id": "w3", "source": _term_ref("I1", "I1_1"), "target": _junc_ref("j_top")},
            {"id": "w4", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_mid")},
            {"id": "w5", "source": _term_ref("I1", "I1_2"), "target": _junc_ref("j_mid")},
            {"id": "w6", "source": _term_ref("V1", "V1_1"), "target": _junc_ref("j_mid")},
            {"id": "w7", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w8", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j_gnd")},
            {"id": "w9", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_gnd")},
        ],
    })
    assert cmath.isclose(res.component_voltages["V1"], 0j, abs_tol=1e-12)
    assert cmath.isclose(res.branch_currents["V1"], 0.2 + 0j, rel_tol=1e-9)
    assert res.branch_currents["I1"] == 0j


def test_complex_gaussian_elimination_row_swap_singular_and_non_mutation() -> None:
    mat = [[0j, 2.0 + 0j], [1.0 + 0j, 3.0 + 0j]]
    rhs = [4.0 + 0j, 5.0 + 0j]
    mat_copy = [list(r) for r in mat]
    rhs_copy = list(rhs)

    sol = solve_complex_linear_system(mat, rhs)
    assert cmath.isclose(sol[0], -1.0 + 0j)
    assert cmath.isclose(sol[1], 2.0 + 0j)
    assert mat == mat_copy
    assert rhs == rhs_copy

    with pytest.raises(SingularCircuitError):
        solve_complex_linear_system([[1.0 + 0j, 2.0 + 0j], [2.0 + 0j, 4.0 + 0j]], [1.0 + 0j, 3.0 + 0j])


def test_contradictory_parallel_ac_voltage_sources_raise_singular_error() -> None:
    netlist = CanonicalNetlist(
        circuit_id="contradictory_ac_v",
        analysis_mode=AnalysisMode.AC,
        node_map=MappingProxyType({"n0": 0, "n1": 1}),
        ground_node_id="n0",
        elements=(
            NetlistElement(
                component_id="VAC1",
                designator="VAC1",
                component_type=ComponentType.AC_VOLTAGE_SOURCE,
                nodes=(1, 0),
                parameters=MappingProxyType({"amplitude": 5.0, "frequency": 60.0, "phase_deg": 0.0, "dc_offset": 0.0}),
            ),
            NetlistElement(
                component_id="VAC2",
                designator="VAC2",
                component_type=ComponentType.AC_VOLTAGE_SOURCE,
                nodes=(1, 0),
                parameters=MappingProxyType({"amplitude": 10.0, "frequency": 60.0, "phase_deg": 0.0, "dc_offset": 0.0}),
            ),
        ),
    )
    with pytest.raises(SingularCircuitError):
        solve_ac(netlist)


def test_frequency_inference_multiple_sources_and_no_ac_sources() -> None:
    # Matching frequencies inferred cleanly
    _, res = _run_ac({
        "circuit_id": "ac_infer_ok",
        "metadata": {"name": "Infer OK"},
        "components": [
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 5.0, "frequency": 60.0}, "terminals": _two_terms("VAC1")},
            {"id": "IAC1", "designator": "IAC1", "type": "ac_current_source", "parameters": {"amplitude": 0.1, "frequency": 60.0}, "terminals": _two_terms("IAC1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j_top"}, {"id": "j_bot"}],
        "connections": [
            {"id": "w1", "source": _term_ref("VAC1", "VAC1_1"), "target": _junc_ref("j_top")},
            {"id": "w2", "source": _term_ref("IAC1", "IAC1_1"), "target": _junc_ref("j_top")},
            {"id": "w3", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j_top")},
            {"id": "w4", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j_bot")},
            {"id": "w5", "source": _term_ref("IAC1", "IAC1_2"), "target": _junc_ref("j_bot")},
            {"id": "w6", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_bot")},
            {"id": "w7", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_bot")},
        ],
    })
    assert math.isclose(res.frequency_hz, 60.0)

    # Mismatched frequencies rejected on inference
    with pytest.raises(ValueError, match="multiple distinct source frequencies"):
        _run_ac({
            "circuit_id": "ac_infer_bad",
            "metadata": {"name": "Infer Bad"},
            "components": [
                {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 5.0, "frequency": 60.0}, "terminals": _two_terms("VAC1")},
                {"id": "IAC1", "designator": "IAC1", "type": "ac_current_source", "parameters": {"amplitude": 0.1, "frequency": 50.0}, "terminals": _two_terms("IAC1")},
                {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
                {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
            ],
            "junctions": [{"id": "j_top"}, {"id": "j_bot"}],
            "connections": [
                {"id": "w1", "source": _term_ref("VAC1", "VAC1_1"), "target": _junc_ref("j_top")},
                {"id": "w2", "source": _term_ref("IAC1", "IAC1_1"), "target": _junc_ref("j_top")},
                {"id": "w3", "source": _term_ref("R1", "R1_1"), "target": _junc_ref("j_top")},
                {"id": "w4", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j_bot")},
                {"id": "w5", "source": _term_ref("IAC1", "IAC1_2"), "target": _junc_ref("j_bot")},
                {"id": "w6", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j_bot")},
                {"id": "w7", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_bot")},
            ],
        })

    # Omitted frequency with no AC sources raises ValueError
    with pytest.raises(ValueError, match="no AC sources exist"):
        _run_ac({
            "circuit_id": "ac_no_src",
            "metadata": {"name": "No AC Src"},
            "components": [
                {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
                {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
            ],
            "connections": [
                {"id": "w1", "source": _term_ref("R1", "R1_1"), "target": _term_ref("GND1", "g")},
                {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("GND1", "g")},
            ],
        })
