"""Fixed-timestep Backward Euler transient analysis solver."""

from collections.abc import Mapping
from dataclasses import dataclass
import math
from types import MappingProxyType

from app.engine.mna import SingularCircuitError, solve_linear_system
from app.engine.netlist import CanonicalNetlist, NetlistElement
from app.schemas.components import ComponentType

DEFAULT_MAX_STEPS = 100_000


@dataclass(frozen=True)
class TransientAnalysisResult:
    """Deeply immutable transient waveform results in SI units."""

    circuit_id: str
    t_stop_s: float
    t_step_s: float
    time_points: tuple[float, ...]
    node_voltages: Mapping[int, tuple[float, ...]]
    branch_currents: Mapping[str, tuple[float, ...]]
    component_voltages: Mapping[str, tuple[float, ...]]
    component_powers: Mapping[str, tuple[float, ...]]


def _validate_time_grid(
    t_stop_s: float,
    t_step_s: float,
    max_steps: int,
) -> tuple[int, tuple[float, ...]]:
    if not math.isfinite(t_stop_s) or t_stop_s <= 0.0:
        raise ValueError("Transient analysis requires a finite positive 't_stop_s'.")
    if not math.isfinite(t_step_s) or t_step_s <= 0.0:
        raise ValueError("Transient analysis requires a finite positive 't_step_s'.")
    if t_step_s > t_stop_s:
        raise ValueError("'t_step_s' must be less than or equal to 't_stop_s'.")

    ratio = t_stop_s / t_step_s
    num_steps = round(ratio)
    if num_steps < 1 or not math.isclose(ratio, num_steps, rel_tol=1e-12, abs_tol=1e-12):
        raise ValueError("t_stop_s must be an integer multiple of t_step_s.")
    if num_steps > max_steps:
        raise ValueError(
            f"Transient step count {num_steps} exceeds max_steps ({max_steps})."
        )

    times = [k * t_step_s for k in range(num_steps)]
    times.append(float(t_stop_s))
    return num_steps, tuple(times)


def _eval_source_at(elem: NetlistElement, t: float) -> float:
    ctype = elem.component_type
    if ctype == ComponentType.DC_VOLTAGE_SOURCE:
        return elem.parameters["voltage"]
    if ctype == ComponentType.DC_CURRENT_SOURCE:
        return elem.parameters["current"]
    # AC_VOLTAGE_SOURCE or AC_CURRENT_SOURCE
    amp = elem.parameters["amplitude"]
    freq = elem.parameters["frequency"]
    phase_rad = math.radians(elem.parameters["phase_deg"])
    dc_offset = elem.parameters["dc_offset"]
    val = dc_offset + amp * math.sin(2.0 * math.pi * freq * t + phase_rad)
    if not math.isfinite(val):
        raise SingularCircuitError(
            f"Non-finite source waveform value for '{elem.component_id}' at t={t}."
        )
    return val


def _stamp_conductance(A: list[list[float]], n0: int, n1: int, g: float) -> None:
    if n0 > 0:
        A[n0 - 1][n0 - 1] += g
    if n1 > 0:
        A[n1 - 1][n1 - 1] += g
    if n0 > 0 and n1 > 0:
        A[n0 - 1][n1 - 1] -= g
        A[n1 - 1][n0 - 1] -= g


def _stamp_voltage_constraint(
    A: list[list[float]], n0: int, n1: int, k: int
) -> None:
    if n0 > 0:
        A[n0 - 1][k] += 1.0
        A[k][n0 - 1] += 1.0
    if n1 > 0:
        A[n1 - 1][k] -= 1.0
        A[k][n1 - 1] -= 1.0


def _solve_initial_t0(
    netlist: CanonicalNetlist,
    num_nodes: int,
) -> tuple[list[float], dict[str, float], dict[str, float]]:
    """Solve t=0 MNA with capacitors as V_C(0) sources and inductors as I_L(0) sources."""
    v_branch_types = {
        ComponentType.DC_VOLTAGE_SOURCE,
        ComponentType.AC_VOLTAGE_SOURCE,
        ComponentType.CAPACITOR,
    }
    branch_comps = [e for e in netlist.elements if e.component_type in v_branch_types]
    size = num_nodes + len(branch_comps)
    A: list[list[float]] = [[0.0] * size for _ in range(size)]
    z: list[float] = [0.0] * size
    branch_idx = {e.component_id: num_nodes + i for i, e in enumerate(branch_comps)}

    for elem in netlist.elements:
        n0, n1 = elem.nodes
        ctype = elem.component_type
        if ctype == ComponentType.RESISTOR:
            _stamp_conductance(A, n0, n1, 1.0 / elem.parameters["resistance"])
        elif ctype == ComponentType.SWITCH:
            is_closed = elem.parameters.get("initial_state", 0.0) >= 0.5
            if is_closed:
                _stamp_conductance(A, n0, n1, 1e6)
        elif ctype in (ComponentType.DC_CURRENT_SOURCE, ComponentType.AC_CURRENT_SOURCE):
            i_val = _eval_source_at(elem, 0.0)
            if n0 > 0:
                z[n0 - 1] -= i_val
            if n1 > 0:
                z[n1 - 1] += i_val
        elif ctype == ComponentType.INDUCTOR:
            i_val = elem.parameters["initial_current"]
            if n0 > 0:
                z[n0 - 1] -= i_val
            if n1 > 0:
                z[n1 - 1] += i_val
        elif ctype in v_branch_types:
            k = branch_idx[elem.component_id]
            _stamp_voltage_constraint(A, n0, n1, k)
            if ctype == ComponentType.CAPACITOR:
                z[k] = elem.parameters["initial_voltage"]
            else:
                z[k] = _eval_source_at(elem, 0.0)

    sol = solve_linear_system(A, z)
    if not all(math.isfinite(v) for v in sol):
        raise SingularCircuitError("Non-finite initial condition solution at t=0.")

    node_v = [0.0] + [sol[i] for i in range(num_nodes)]
    v_c_prev: dict[str, float] = {}
    i_l_prev: dict[str, float] = {}
    comp_i_0: dict[str, float] = {}

    for elem in netlist.elements:
        n0, n1 = elem.nodes
        v_comp = node_v[n0] - node_v[n1]
        ctype = elem.component_type
        if ctype == ComponentType.RESISTOR:
            comp_i_0[elem.component_id] = v_comp / elem.parameters["resistance"]
        elif ctype == ComponentType.SWITCH:
            is_closed = elem.parameters.get("initial_state", 0.0) >= 0.5
            comp_i_0[elem.component_id] = v_comp * (1e6 if is_closed else 0.0)
        elif ctype == ComponentType.CAPACITOR:
            v_c_prev[elem.component_id] = v_comp
            comp_i_0[elem.component_id] = sol[branch_idx[elem.component_id]]
        elif ctype == ComponentType.INDUCTOR:
            i_l = elem.parameters["initial_current"]
            i_l_prev[elem.component_id] = i_l
            comp_i_0[elem.component_id] = i_l
        elif ctype in (ComponentType.DC_CURRENT_SOURCE, ComponentType.AC_CURRENT_SOURCE):
            comp_i_0[elem.component_id] = _eval_source_at(elem, 0.0)
        else:
            comp_i_0[elem.component_id] = sol[branch_idx[elem.component_id]]

    return node_v, comp_i_0, v_c_prev | i_l_prev


def solve_transient(
    netlist: CanonicalNetlist,
    t_stop_s: float,
    t_step_s: float,
    max_steps: int = DEFAULT_MAX_STEPS,
) -> TransientAnalysisResult:
    """Solve fixed-timestep Backward Euler transient analysis for a CanonicalNetlist."""
    if netlist.ground_node_id is None:
        raise SingularCircuitError(
            f"Circuit '{netlist.circuit_id}' has no ground reference node."
        )

    num_steps, time_points = _validate_time_grid(t_stop_s, t_step_s, max_steps)
    num_nodes = max((nid for nid in netlist.node_map.values()), default=0)

    node_v_0, comp_i_0, init_states = _solve_initial_t0(netlist, num_nodes)
    v_c_prev = {
        e.component_id: init_states[e.component_id]
        for e in netlist.elements
        if e.component_type == ComponentType.CAPACITOR
    }
    i_l_prev = {
        e.component_id: init_states[e.component_id]
        for e in netlist.elements
        if e.component_type == ComponentType.INDUCTOR
    }

    # Pre-allocate output lists
    node_voltages_out: dict[int, list[float]] = {
        nid: [node_v_0[nid]] for nid in range(num_nodes + 1)
    }
    branch_currents_out: dict[str, list[float]] = {
        e.component_id: [comp_i_0[e.component_id]] for e in netlist.elements
    }
    comp_voltages_out: dict[str, list[float]] = {}
    comp_powers_out: dict[str, list[float]] = {}
    for e in netlist.elements:
        v0 = node_v_0[e.nodes[0]] - node_v_0[e.nodes[1]]
        comp_voltages_out[e.component_id] = [v0]
        comp_powers_out[e.component_id] = [v0 * comp_i_0[e.component_id]]

    # Assemble fixed Backward Euler MNA matrix A once
    v_branch_types = {
        ComponentType.DC_VOLTAGE_SOURCE,
        ComponentType.AC_VOLTAGE_SOURCE,
    }
    branch_comps = [e for e in netlist.elements if e.component_type in v_branch_types]
    size = num_nodes + len(branch_comps)
    A: list[list[float]] = [[0.0] * size for _ in range(size)]
    branch_idx = {e.component_id: num_nodes + i for i, e in enumerate(branch_comps)}

    def _build_mna_matrix(switch_states: dict[str, bool]) -> list[list[float]]:
        mat = [[0.0] * size for _ in range(size)]
        for elem in netlist.elements:
            n0, n1 = elem.nodes
            ctype = elem.component_type
            if ctype == ComponentType.RESISTOR:
                _stamp_conductance(mat, n0, n1, 1.0 / elem.parameters["resistance"])
            elif ctype == ComponentType.SWITCH:
                if switch_states.get(elem.component_id, False):
                    _stamp_conductance(mat, n0, n1, 1e6)
            elif ctype == ComponentType.CAPACITOR:
                _stamp_conductance(mat, n0, n1, elem.parameters["capacitance"] / t_step_s)
            elif ctype == ComponentType.INDUCTOR:
                _stamp_conductance(mat, n0, n1, t_step_s / elem.parameters["inductance"])
            elif ctype in v_branch_types:
                _stamp_voltage_constraint(mat, n0, n1, branch_idx[elem.component_id])
        return mat

    current_switch_states = {
        e.component_id: (e.parameters.get("initial_state", 0.0) >= 0.5)
        for e in netlist.elements
        if e.component_type == ComponentType.SWITCH
    }
    A = _build_mna_matrix(current_switch_states)

    # Time-stepping loop k = 1 .. num_steps
    for step in range(1, num_steps + 1):
        t = time_points[step]

        # Check if any switch state changes at time t
        matrix_changed = False
        for elem in netlist.elements:
            if elem.component_type == ComponentType.SWITCH and elem.switch_events:
                # Find latest event time <= t (with small floating tolerance)
                state = elem.parameters.get("initial_state", 0.0) >= 0.5
                for ev in elem.switch_events:
                    if ev.time_s <= t + 1e-12:
                        state = (ev.target_state == "closed")
                if state != current_switch_states[elem.component_id]:
                    current_switch_states[elem.component_id] = state
                    matrix_changed = True

        if matrix_changed:
            A = _build_mna_matrix(current_switch_states)

        z: list[float] = [0.0] * size

        for elem in netlist.elements:
            n0, n1 = elem.nodes
            ctype = elem.component_type
            if ctype == ComponentType.CAPACITOR:
                g_c = elem.parameters["capacitance"] / t_step_s
                i_eq = g_c * v_c_prev[elem.component_id]
                if n0 > 0:
                    z[n0 - 1] += i_eq
                if n1 > 0:
                    z[n1 - 1] -= i_eq
            elif ctype == ComponentType.INDUCTOR:
                i_eq = i_l_prev[elem.component_id]
                if n0 > 0:
                    z[n0 - 1] -= i_eq
                if n1 > 0:
                    z[n1 - 1] += i_eq
            elif ctype in (ComponentType.DC_CURRENT_SOURCE, ComponentType.AC_CURRENT_SOURCE):
                i_val = _eval_source_at(elem, t)
                if n0 > 0:
                    z[n0 - 1] -= i_val
                if n1 > 0:
                    z[n1 - 1] += i_val
            elif ctype in v_branch_types:
                z[branch_idx[elem.component_id]] = _eval_source_at(elem, t)

        sol = solve_linear_system(A, z)
        if not all(math.isfinite(v) for v in sol):
            raise SingularCircuitError(f"Non-finite transient solution at t={t}.")

        node_v = [0.0] + [sol[i] for i in range(num_nodes)]
        for nid in range(num_nodes + 1):
            node_voltages_out[nid].append(node_v[nid])

        for elem in netlist.elements:
            n0, n1 = elem.nodes
            v_comp = node_v[n0] - node_v[n1]
            ctype = elem.component_type
            if ctype == ComponentType.RESISTOR:
                i_comp = v_comp / elem.parameters["resistance"]
            elif ctype == ComponentType.SWITCH:
                is_closed = current_switch_states.get(elem.component_id, False)
                i_comp = v_comp * (1e6 if is_closed else 0.0)
            elif ctype == ComponentType.CAPACITOR:
                g_c = elem.parameters["capacitance"] / t_step_s
                i_comp = g_c * (v_comp - v_c_prev[elem.component_id])
                v_c_prev[elem.component_id] = v_comp
            elif ctype == ComponentType.INDUCTOR:
                g_l = t_step_s / elem.parameters["inductance"]
                i_comp = i_l_prev[elem.component_id] + g_l * v_comp
                i_l_prev[elem.component_id] = i_comp
            elif ctype in (ComponentType.DC_CURRENT_SOURCE, ComponentType.AC_CURRENT_SOURCE):
                i_comp = _eval_source_at(elem, t)
            else:
                i_comp = sol[branch_idx[elem.component_id]]

            branch_currents_out[elem.component_id].append(i_comp)
            comp_voltages_out[elem.component_id].append(v_comp)
            comp_powers_out[elem.component_id].append(v_comp * i_comp)

    return TransientAnalysisResult(
        circuit_id=netlist.circuit_id,
        t_stop_s=float(t_stop_s),
        t_step_s=float(t_step_s),
        time_points=time_points,
        node_voltages=MappingProxyType({k: tuple(v) for k, v in node_voltages_out.items()}),
        branch_currents=MappingProxyType({k: tuple(v) for k, v in branch_currents_out.items()}),
        component_voltages=MappingProxyType({k: tuple(v) for k, v in comp_voltages_out.items()}),
        component_powers=MappingProxyType({k: tuple(v) for k, v in comp_powers_out.items()}),
    )
