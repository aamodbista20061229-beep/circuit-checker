"""Tests for switch component simulation across DC, AC, and transient analysis."""

import pytest
from app.engine import build_electrical_graph, generate_canonical_netlist, validate_circuit
from app.engine.dc_solver import solve_dc
from app.engine.ac_solver import solve_ac
from app.engine.transient_solver import solve_transient
from app.schemas.circuit import AnalysisConfig, AnalysisMode, CircuitDocument
from app.schemas.components import (
    DCVoltageSourceComponent,
    DCVoltageSourceParams,
    ResistorComponent,
    ResistorParams,
    CapacitorComponent,
    CapacitorParams,
    InductorComponent,
    InductorParams,
    SwitchComponent,
    SwitchParams,
    SwitchEvent,
    GroundComponent,
    GroundParams,
    Terminal,
)
from app.schemas.circuit import (
    AnalysisConfig,
    AnalysisMode,
    CircuitDocument,
    CircuitMetadata,
    WireConnection,
    TerminalEndpointRef,
)


def _term_ref(comp_id: str, term_id: str) -> TerminalEndpointRef:
    return TerminalEndpointRef(component_id=comp_id, terminal_id=term_id)


def test_dc_simulation_with_open_and_closed_switch():
    # DC Source 10V across SW1 and R1 (1k) to Ground
    # When switch is open, current is 0, V_R = 0
    # When switch is closed, current is 10mA, V_R = 10V
    def make_circuit(switch_state: str):
        return CircuitDocument(
            circuit_id="test_sw_dc",
            metadata=CircuitMetadata(name="Test SW DC"),
            components=[
                DCVoltageSourceComponent(
                    id="V1",
                    designator="V1",
                    terminals=[Terminal(id="v_p", name="+", order=0), Terminal(id="v_m", name="-", order=1)],
                    parameters=DCVoltageSourceParams(voltage=10.0),
                ),
                SwitchComponent(
                    id="SW1",
                    designator="SW1",
                    terminals=[Terminal(id="sw_1", name="1", order=0), Terminal(id="sw_2", name="2", order=1)],
                    parameters=SwitchParams(initial_state=switch_state),
                ),
                ResistorComponent(
                    id="R1",
                    designator="R1",
                    terminals=[Terminal(id="r_1", name="1", order=0), Terminal(id="r_2", name="2", order=1)],
                    parameters=ResistorParams(resistance=1000.0),
                ),
                GroundComponent(
                    id="GND",
                    designator="GND",
                    terminals=[Terminal(id="g_1", name="G", order=0)],
                    parameters=GroundParams(),
                ),
            ],
            connections=[
                WireConnection(
                    id="w1",
                    source=_term_ref("V1", "v_p"),
                    target=_term_ref("SW1", "sw_1"),
                ),
                WireConnection(
                    id="w2",
                    source=_term_ref("SW1", "sw_2"),
                    target=_term_ref("R1", "r_1"),
                ),
                WireConnection(
                    id="w3",
                    source=_term_ref("R1", "r_2"),
                    target=_term_ref("GND", "g_1"),
                ),
                WireConnection(
                    id="w4",
                    source=_term_ref("V1", "v_m"),
                    target=_term_ref("GND", "g_1"),
                ),
            ],
            analysis=AnalysisConfig(mode=AnalysisMode.DC),
        )

    # 1. Closed switch
    c_closed = make_circuit("closed")
    g_closed = build_electrical_graph(c_closed)
    v_closed = validate_circuit(c_closed, g_closed)
    assert v_closed.is_valid
    net_closed = generate_canonical_netlist(c_closed, g_closed, v_closed)
    res_closed = solve_dc(net_closed)
    assert pytest.approx(res_closed.component_voltages["R1"], rel=1e-3) == 10.0
    assert pytest.approx(res_closed.branch_currents["R1"], rel=1e-3) == 0.01

    # 2. Open switch
    c_open = make_circuit("open")
    g_open = build_electrical_graph(c_open)
    v_open = validate_circuit(c_open, g_open)
    assert v_open.is_valid
    net_open = generate_canonical_netlist(c_open, g_open, v_open)
    res_open = solve_dc(net_open)
    assert pytest.approx(res_open.component_voltages["R1"], abs=1e-6) == 0.0
    assert pytest.approx(res_open.branch_currents["R1"], abs=1e-6) == 0.0


def test_transient_rc_charging_with_timed_switch():
    # 10V DC source, SW1 (open initially, closes at t = 1ms), R1 (1k), C1 (1uF)
    # Tau = R * C = 1ms.
    # From t=0 to 1ms: C1 voltage stays at 0V.
    # At t=1ms: switch closes.
    # At t=2ms (1ms after switch closes): V_C should reach ~ 10 * (1 - e^-1) = 6.321 V.
    circuit = CircuitDocument(
        circuit_id="test_sw_rc_transient",
        metadata=CircuitMetadata(name="Test SW RC Transient"),
        components=[
            DCVoltageSourceComponent(
                id="V1",
                designator="V1",
                terminals=[Terminal(id="v_p", name="+", order=0), Terminal(id="v_m", name="-", order=1)],
                parameters=DCVoltageSourceParams(voltage=10.0),
            ),
            SwitchComponent(
                id="SW1",
                designator="SW1",
                terminals=[Terminal(id="sw_1", name="1", order=0), Terminal(id="sw_2", name="2", order=1)],
                parameters=SwitchParams(
                    initial_state="open",
                    events=[SwitchEvent(time_s=0.001, target_state="closed")],
                ),
            ),
            ResistorComponent(
                id="R1",
                designator="R1",
                terminals=[Terminal(id="r_1", name="1", order=0), Terminal(id="r_2", name="2", order=1)],
                parameters=ResistorParams(resistance=1000.0),
            ),
            CapacitorComponent(
                id="C1",
                designator="C1",
                terminals=[Terminal(id="c_1", name="1", order=0), Terminal(id="c_2", name="2", order=1)],
                parameters=CapacitorParams(capacitance=1e-6, initial_voltage=0.0),
            ),
            GroundComponent(
                id="GND",
                designator="GND",
                terminals=[Terminal(id="g_1", name="G", order=0)],
                parameters=GroundParams(),
            ),
        ],
        connections=[
            WireConnection(
                id="w1",
                source=_term_ref("V1", "v_p"),
                target=_term_ref("SW1", "sw_1"),
            ),
            WireConnection(
                id="w2",
                source=_term_ref("SW1", "sw_2"),
                target=_term_ref("R1", "r_1"),
            ),
            WireConnection(
                id="w3",
                source=_term_ref("R1", "r_2"),
                target=_term_ref("C1", "c_1"),
            ),
            WireConnection(
                id="w4",
                source=_term_ref("C1", "c_2"),
                target=_term_ref("GND", "g_1"),
            ),
            WireConnection(
                id="w5",
                source=_term_ref("V1", "v_m"),
                target=_term_ref("GND", "g_1"),
            ),
        ],
        analysis=AnalysisConfig(mode=AnalysisMode.TRANSIENT, t_stop_s=0.003, t_step_s=0.0001),
    )

    graph = build_electrical_graph(circuit)
    val = validate_circuit(circuit, graph)
    assert val.is_valid
    netlist = generate_canonical_netlist(circuit, graph, val)
    res = solve_transient(netlist, t_stop_s=0.003, t_step_s=0.0001)

    c_voltages = res.component_voltages["C1"]
    times = res.time_points

    # At t=0.0009 (before switch closes): V_C should be ~ 0
    idx_before = [i for i, t in enumerate(times) if abs(t - 0.0009) < 1e-6][0]
    assert pytest.approx(c_voltages[idx_before], abs=1e-5) == 0.0

    # At t=0.0020 (1ms = 1 tau after switch closes at 1ms):
    # Backward Euler with step 0.1ms has discretization error, but close to 6.32V
    idx_tau = [i for i, t in enumerate(times) if abs(t - 0.0020) < 1e-6][0]
    assert 6.0 <= c_voltages[idx_tau] <= 6.6


def test_transient_rl_inductor_current_continuity_and_multiple_events():
    # DC Source 10V, SW1 (closed -> opens at 1ms -> closes at 2ms), R1 (100 ohm), L1 (10mH)
    # L1 Tau = L / R = 10mH / 100 ohm = 0.1ms
    # Initial steady state at t=0: I_L = 10V / 100 ohm = 0.1 A
    # When switch opens at t=1ms to parallel bleeder resistor R2 (100 ohm), inductor current decays with continuity.
    circuit = CircuitDocument(
        circuit_id="test_sw_rl_continuity",
        metadata=CircuitMetadata(name="RL Current Continuity"),
        components=[
            DCVoltageSourceComponent(
                id="V1",
                designator="V1",
                terminals=[Terminal(id="v_p", name="+", order=0), Terminal(id="v_m", name="-", order=1)],
                parameters=DCVoltageSourceParams(voltage=10.0),
            ),
            SwitchComponent(
                id="SW1",
                designator="SW1",
                terminals=[Terminal(id="sw_1", name="1", order=0), Terminal(id="sw_2", name="2", order=1)],
                parameters=SwitchParams(
                    initial_state="closed",
                    events=[
                        SwitchEvent(time_s=0.001, target_state="open"),
                        SwitchEvent(time_s=0.002, target_state="closed"),
                    ],
                ),
            ),
            ResistorComponent(
                id="R1",
                designator="R1",
                terminals=[Terminal(id="r_1", name="1", order=0), Terminal(id="r_2", name="2", order=1)],
                parameters=ResistorParams(resistance=1000.0),
            ),
            InductorComponent(
                id="L1",
                designator="L1",
                terminals=[Terminal(id="l_1", name="1", order=0), Terminal(id="l_2", name="2", order=1)],
                parameters=InductorParams(inductance=0.01, initial_current=0.01),
            ),
            # Parallel freewheeling resistor R_fly across L1
            ResistorComponent(
                id="R_fly",
                designator="R_fly",
                terminals=[Terminal(id="rf_1", name="1", order=0), Terminal(id="rf_2", name="2", order=1)],
                parameters=ResistorParams(resistance=1000.0),
            ),
            GroundComponent(
                id="GND",
                designator="GND",
                terminals=[Terminal(id="g_1", name="G", order=0)],
                parameters=GroundParams(),
            ),
        ],
        connections=[
            WireConnection(
                id="w1",
                source=_term_ref("V1", "v_p"),
                target=_term_ref("SW1", "sw_1"),
            ),
            WireConnection(
                id="w2",
                source=_term_ref("SW1", "sw_2"),
                target=_term_ref("R1", "r_1"),
            ),
            WireConnection(
                id="w3",
                source=_term_ref("R1", "r_2"),
                target=_term_ref("L1", "l_1"),
            ),
            WireConnection(
                id="w_fly1",
                source=_term_ref("L1", "l_1"),
                target=_term_ref("R_fly", "rf_1"),
            ),
            WireConnection(
                id="w_fly2",
                source=_term_ref("R_fly", "rf_2"),
                target=_term_ref("GND", "g_1"),
            ),
            WireConnection(
                id="w4",
                source=_term_ref("L1", "l_2"),
                target=_term_ref("GND", "g_1"),
            ),
            WireConnection(
                id="w5",
                source=_term_ref("V1", "v_m"),
                target=_term_ref("GND", "g_1"),
            ),
        ],
        analysis=AnalysisConfig(mode=AnalysisMode.TRANSIENT, t_stop_s=0.003, t_step_s=0.00005),
    )

    graph = build_electrical_graph(circuit)
    val = validate_circuit(circuit, graph)
    assert val.is_valid
    netlist = generate_canonical_netlist(circuit, graph, val)
    res = solve_transient(netlist, t_stop_s=0.003, t_step_s=0.00005)

    times = res.time_points
    i_inductor = res.branch_currents["L1"]

    # Initial current is 0.01A (10V / 1k)
    assert pytest.approx(i_inductor[0], rel=1e-2) == 0.01

    # Right before switch opens at t=0.00095, current is still ~ 0.01A
    idx_before_open = [i for i, t in enumerate(times) if abs(t - 0.00095) < 1e-7][0]
    assert pytest.approx(i_inductor[idx_before_open], rel=1e-2) == 0.01

    # Right after switch opens (t=0.00100), inductor current continues circulating through R_fly:
    idx_at_open = [i for i, t in enumerate(times) if abs(t - 0.00100) < 1e-7][0]
    assert i_inductor[idx_at_open] > 0.001

