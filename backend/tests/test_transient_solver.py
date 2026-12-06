"""Unit tests for fixed-timestep Backward Euler transient analysis."""

import math
import pytest

from app.engine import (
    SingularCircuitError,
    build_electrical_graph,
    generate_canonical_netlist,
    solve_transient,
    validate_circuit,
)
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


def _run_transient(payload: dict, t_stop_s: float, t_step_s: float, max_steps: int = 100_000):
    doc = CircuitDocument.model_validate(payload)
    graph = build_electrical_graph(doc)
    val = validate_circuit(doc, graph)
    net = generate_canonical_netlist(doc, graph, val)
    return net, solve_transient(net, t_stop_s=t_stop_s, t_step_s=t_step_s, max_steps=max_steps)


def test_rc_charging_and_discharging() -> None:
    # R = 1k, C = 1uF => tau = 1ms. V_s = 10V. dt = tau / 200 = 5us.
    r = 1000.0
    c = 1e-6
    tau = r * c
    dt = tau / 200.0
    t_stop = 2.0 * tau

    _, res = _run_transient({
        "circuit_id": "rc_charge",
        "metadata": {"name": "RC Charge"},
        "analysis": {"mode": "transient", "t_stop_s": t_stop, "t_step_s": dt},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 10.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": r}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": c, "initial_voltage": 0.0}, "terminals": _two_terms("C1")},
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
    }, t_stop_s=t_stop, t_step_s=dt)

    assert res.time_points[0] == 0.0
    assert res.time_points[-1] == t_stop
    assert res.component_voltages["C1"][0] == 0.0
    expected_final = 10.0 * (1.0 - math.exp(-2.0))
    assert math.isclose(res.component_voltages["C1"][-1], expected_final, rel_tol=1e-2)


def test_rl_current_growth() -> None:
    # R = 10 ohm, L = 10mH => tau = 1ms. V_s = 10V => I_inf = 1A.
    r = 10.0
    l = 10e-3
    tau = l / r
    dt = tau / 200.0
    t_stop = 2.0 * tau

    _, res = _run_transient({
        "circuit_id": "rl_growth",
        "metadata": {"name": "RL Growth"},
        "analysis": {"mode": "transient", "t_stop_s": t_stop, "t_step_s": dt},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 10.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": r}, "terminals": _two_terms("R1")},
            {"id": "L1", "designator": "L1", "type": "inductor", "parameters": {"inductance": l, "initial_current": 0.0}, "terminals": _two_terms("L1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("L1", "L1_1")},
            {"id": "w3", "source": _term_ref("L1", "L1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }, t_stop_s=t_stop, t_step_s=dt)

    assert res.branch_currents["L1"][0] == 0.0
    expected_final = 1.0 * (1.0 - math.exp(-2.0))
    assert math.isclose(res.branch_currents["L1"][-1], expected_final, rel_tol=1e-2)


def test_timestep_refinement_improves_accuracy() -> None:
    payload = {
        "circuit_id": "rc_refine",
        "metadata": {"name": "RC Refinement"},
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
    t_stop = 1e-3
    exact = 10.0 * (1.0 - math.exp(-1.0))
    _, coarse = _run_transient(payload, t_stop_s=t_stop, t_step_s=1e-4)
    _, fine = _run_transient(payload, t_stop_s=t_stop, t_step_s=2.5e-5)
    err_coarse = abs(coarse.component_voltages["C1"][-1] - exact)
    err_fine = abs(fine.component_voltages["C1"][-1] - exact)
    assert err_fine < err_coarse


def test_ac_source_time_domain_waveform_at_t0_and_later() -> None:
    # v(t) = 2.0 + 5.0 * sin(2*pi*100*t + pi/2) => v(0) = 7.0V
    _, res = _run_transient({
        "circuit_id": "ac_time",
        "metadata": {"name": "AC Time Domain"},
        "components": [
            {"id": "VAC1", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 5.0, "frequency": 100.0, "phase_deg": 90.0, "dc_offset": 2.0}, "terminals": _two_terms("VAC1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 10.0}, "terminals": _two_terms("R1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("VAC1", "VAC1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("VAC1", "VAC1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }, t_stop_s=0.01, t_step_s=0.0025)
    assert math.isclose(res.component_voltages["R1"][0], 7.0)
    assert math.isclose(res.component_voltages["R1"][1], 2.0, abs_tol=1e-12)


def test_time_grid_validation_and_contradictory_initial_conditions() -> None:
    payload = {
        "circuit_id": "grid_err",
        "metadata": {"name": "Grid Err"},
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
    }
    with pytest.raises(ValueError, match="integer multiple"):
        _run_transient(payload, t_stop_s=0.01, t_step_s=0.003)

    with pytest.raises(ValueError, match="exceeds max_steps"):
        _run_transient(payload, t_stop_s=1.0, t_step_s=0.01, max_steps=10)

    # Contradictory initial condition: C1 (initial_voltage=0V) in parallel with V1 (5V)
    with pytest.raises(SingularCircuitError):
        _run_transient({
            "circuit_id": "bad_ic",
            "metadata": {"name": "Bad IC"},
            "components": [
                {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 5.0}, "terminals": _two_terms("V1")},
                {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6, "initial_voltage": 0.0}, "terminals": _two_terms("C1")},
                {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
            ],
            "junctions": [{"id": "j_top"}, {"id": "j_bot"}],
            "connections": [
                {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _junc_ref("j_top")},
                {"id": "w2", "source": _term_ref("C1", "C1_1"), "target": _junc_ref("j_top")},
                {"id": "w3", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j_bot")},
                {"id": "w4", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j_bot")},
                {"id": "w5", "source": _term_ref("GND1", "g"), "target": _junc_ref("j_bot")},
            ],
        }, t_stop_s=0.01, t_step_s=0.001)


def test_rc_discharging_from_initial_voltage() -> None:
    r = 1000.0
    c = 1e-6
    tau = r * c
    dt = tau / 200.0
    t_stop = 2.0 * tau
    v0 = 8.0

    _, res = _run_transient({
        "circuit_id": "rc_discharge",
        "metadata": {"name": "RC Discharge"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": r}, "terminals": _two_terms("R1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": c, "initial_voltage": v0}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("C1", "C1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }, t_stop_s=t_stop, t_step_s=dt)

    assert math.isclose(res.component_voltages["C1"][0], v0)
    expected_final = v0 * math.exp(-2.0)
    assert math.isclose(res.component_voltages["C1"][-1], expected_final, rel_tol=1e-2)


def test_rl_current_decay_from_initial_current() -> None:
    r = 10.0
    l = 10e-3
    tau = l / r
    dt = tau / 200.0
    t_stop = 2.0 * tau
    i0 = 2.0

    _, res = _run_transient({
        "circuit_id": "rl_decay",
        "metadata": {"name": "RL Decay"},
        "components": [
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": r}, "terminals": _two_terms("R1")},
            {"id": "L1", "designator": "L1", "type": "inductor", "parameters": {"inductance": l, "initial_current": i0}, "terminals": _two_terms("L1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("L1", "L1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("L1", "L1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }, t_stop_s=t_stop, t_step_s=dt)

    assert math.isclose(res.branch_currents["L1"][0], i0)
    expected_final = i0 * math.exp(-2.0)
    assert math.isclose(res.branch_currents["L1"][-1], expected_final, rel_tol=1e-2)


def test_series_rlc_overdamped_response_and_energy_balance() -> None:
    # Overdamped series RLC: R = 100 ohm, L = 10mH, C = 10uF, V_s = 10V
    # alpha = R/(2L) = 5000, omega_0 = 1/sqrt(LC) = 3162.28 -> overdamped
    r = 100.0
    l = 10e-3
    c = 10e-6
    dt = 1e-5
    t_stop = 2e-3

    _, res = _run_transient({
        "circuit_id": "rlc_over",
        "metadata": {"name": "RLC Overdamped"},
        "components": [
            {"id": "V1", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": 10.0}, "terminals": _two_terms("V1")},
            {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": r}, "terminals": _two_terms("R1")},
            {"id": "L1", "designator": "L1", "type": "inductor", "parameters": {"inductance": l, "initial_current": 0.0}, "terminals": _two_terms("L1")},
            {"id": "C1", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": c, "initial_voltage": 0.0}, "terminals": _two_terms("C1")},
            {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _term_ref("L1", "L1_1")},
            {"id": "w3", "source": _term_ref("L1", "L1_2"), "target": _term_ref("C1", "C1_1")},
            {"id": "w4", "source": _term_ref("C1", "C1_2"), "target": _junc_ref("j0")},
            {"id": "w5", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w6", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }, t_stop_s=t_stop, t_step_s=dt)

    # Overdamped: capacitor voltage stays monotonically between 0 and 10V
    vc = res.component_voltages["C1"]
    assert all(0.0 <= v <= 10.0 + 1e-9 for v in vc)

    # Energy balance via trapezoidal integration of instantaneous power
    def _trapz(samples: tuple[float, ...]) -> float:
        return sum(0.5 * (samples[k] + samples[k + 1]) * dt for k in range(len(samples) - 1))

    e_source_delivered = -_trapz(res.component_powers["V1"])
    e_r_dissipated = _trapz(res.component_powers["R1"])
    e_c_final = 0.5 * c * (vc[-1] ** 2)
    e_l_final = 0.5 * l * (res.branch_currents["L1"][-1] ** 2)
    e_stored_and_dissipated = e_c_final + e_l_final + e_r_dissipated

    # Backward Euler introduces small numerical dissipation; balance holds within 2%
    assert math.isclose(e_source_delivered, e_stored_and_dissipated, rel_tol=0.02)


def test_transient_result_immutability_and_invalid_circuits() -> None:
    _, res = _run_transient({
        "circuit_id": "tr_imm",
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
    }, t_stop_s=0.01, t_step_s=0.005)

    with pytest.raises(TypeError):
        res.node_voltages[0] = (0.0,)  # type: ignore[index]
    with pytest.raises(TypeError):
        res.branch_currents["R1"] = (0.0,)  # type: ignore[index]

    # Ungrounded circuit raises SingularCircuitError
    with pytest.raises(SingularCircuitError):
        _run_transient({
            "circuit_id": "tr_no_gnd",
            "metadata": {"name": "No Ground"},
            "components": [
                {"id": "R1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("R1")},
            ],
        }, t_stop_s=0.01, t_step_s=0.005)

    # Contradictory inductor initial current: L1 (I0=2A) in series with I1 (5A)
    with pytest.raises(SingularCircuitError):
        _run_transient({
            "circuit_id": "bad_ind_ic",
            "metadata": {"name": "Bad Inductor IC"},
            "components": [
                {"id": "I1", "designator": "I1", "type": "dc_current_source", "parameters": {"current": 5.0}, "terminals": _two_terms("I1")},
                {"id": "L1", "designator": "L1", "type": "inductor", "parameters": {"inductance": 1e-3, "initial_current": 2.0}, "terminals": _two_terms("L1")},
                {"id": "GND1", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "g", "name": "gnd", "order": 0}]},
            ],
            "junctions": [{"id": "j0"}],
            "connections": [
                {"id": "w1", "source": _term_ref("I1", "I1_1"), "target": _term_ref("L1", "L1_1")},
                {"id": "w2", "source": _term_ref("L1", "L1_2"), "target": _junc_ref("j0")},
                {"id": "w3", "source": _term_ref("I1", "I1_2"), "target": _junc_ref("j0")},
                {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
            ],
        }, t_stop_s=0.01, t_step_s=0.005)
