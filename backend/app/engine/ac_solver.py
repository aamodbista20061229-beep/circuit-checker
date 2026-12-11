"""Frequency-domain AC steady-state phasor analysis using complex MNA."""

from collections.abc import Mapping
from dataclasses import dataclass
import cmath
import math
from types import MappingProxyType

from app.engine.mna import SingularCircuitError
from app.engine.netlist import CanonicalNetlist
from app.schemas.components import ComponentType


@dataclass(frozen=True)
class ComplexMNASystem:
    """Assembled complex-valued MNA linear system A x = z."""

    matrix: list[list[complex]]
    rhs: list[complex]
    num_nodes: int
    frequency_hz: float
    omega_rad_s: float
    branch_component_ids: tuple[str, ...]
    branch_index_by_component: dict[str, int]


@dataclass(frozen=True)
class ACAnalysisResult:
    """Deeply immutable AC steady-state phasor results (peak phasors, SI units)."""

    circuit_id: str
    frequency_hz: float
    omega_rad_s: float
    node_voltages: Mapping[int, complex]
    branch_currents: Mapping[str, complex]
    component_voltages: Mapping[str, complex]
    complex_powers: Mapping[str, complex]


def _freq_close(f1: float, f2: float) -> bool:
    return math.isclose(f1, f2, rel_tol=1e-9, abs_tol=1e-12)


def _resolve_frequency(netlist: CanonicalNetlist, frequency_hz: float | None) -> float:
    ac_freqs = [
        elem.parameters["frequency"]
        for elem in netlist.elements
        if elem.component_type
        in (ComponentType.AC_VOLTAGE_SOURCE, ComponentType.AC_CURRENT_SOURCE)
    ]

    if frequency_hz is not None:
        if not math.isfinite(frequency_hz) or frequency_hz <= 0.0:
            raise ValueError("AC analysis requires a finite positive 'frequency_hz'.")
        for f in ac_freqs:
            if not _freq_close(f, frequency_hz):
                raise ValueError(
                    f"AC source frequency {f} Hz does not match requested {frequency_hz} Hz."
                )
        return float(frequency_hz)

    if not ac_freqs:
        raise ValueError(
            "AC analysis requires an explicit 'frequency_hz' when no AC sources exist."
        )
    ref_freq = ac_freqs[0]
    for f in ac_freqs[1:]:
        if not _freq_close(f, ref_freq):
            raise ValueError(
                f"Cannot infer AC frequency: multiple distinct source frequencies ({ref_freq} Hz, {f} Hz)."
            )
    return float(ref_freq)


def _phasor(amplitude: float, phase_deg: float) -> complex:
    return cmath.rect(amplitude, math.radians(phase_deg))


def assemble_ac_mna(
    netlist: CanonicalNetlist,
    frequency_hz: float | None = None,
) -> ComplexMNASystem:
    """Assemble the complex-valued AC MNA matrix A and RHS vector z."""
    if netlist.ground_node_id is None:
        raise SingularCircuitError(
            f"Circuit '{netlist.circuit_id}' has no ground reference node."
        )

    resolved_freq = _resolve_frequency(netlist, frequency_hz)
    omega = 2.0 * math.pi * resolved_freq

    num_nodes = max((nid for nid in netlist.node_map.values()), default=0)
    voltage_branch_types = {
        ComponentType.DC_VOLTAGE_SOURCE,
        ComponentType.AC_VOLTAGE_SOURCE,
    }
    branch_comps = [
        elem for elem in netlist.elements if elem.component_type in voltage_branch_types
    ]
    size = num_nodes + len(branch_comps)

    A: list[list[complex]] = [[0j] * size for _ in range(size)]
    z: list[complex] = [0j] * size
    branch_index_by_component: dict[str, int] = {
        elem.component_id: num_nodes + idx for idx, elem in enumerate(branch_comps)
    }

    for elem in netlist.elements:
        n0, n1 = elem.nodes
        ctype = elem.component_type

        if ctype in (ComponentType.RESISTOR, ComponentType.CAPACITOR, ComponentType.INDUCTOR, ComponentType.SWITCH):
            if ctype == ComponentType.RESISTOR:
                y = complex(1.0 / elem.parameters["resistance"], 0.0)
            elif ctype == ComponentType.SWITCH:
                is_closed = elem.parameters.get("initial_state", 0.0) >= 0.5
                y = complex(1e6 if is_closed else 0.0, 0.0)
            elif ctype == ComponentType.CAPACITOR:
                y = complex(0.0, omega * elem.parameters["capacitance"])
            else:
                y = complex(0.0, -1.0 / (omega * elem.parameters["inductance"]))

            if n0 > 0:
                A[n0 - 1][n0 - 1] += y
            if n1 > 0:
                A[n1 - 1][n1 - 1] += y
            if n0 > 0 and n1 > 0:
                A[n0 - 1][n1 - 1] -= y
                A[n1 - 1][n0 - 1] -= y

        elif ctype == ComponentType.AC_CURRENT_SOURCE:
            i_ac = _phasor(elem.parameters["amplitude"], elem.parameters["phase_deg"])
            if n0 > 0:
                z[n0 - 1] -= i_ac
            if n1 > 0:
                z[n1 - 1] += i_ac

        elif ctype in voltage_branch_types:
            k = branch_index_by_component[elem.component_id]
            if n0 > 0:
                A[n0 - 1][k] += 1.0
                A[k][n0 - 1] += 1.0
            if n1 > 0:
                A[n1 - 1][k] -= 1.0
                A[k][n1 - 1] -= 1.0

            if ctype == ComponentType.AC_VOLTAGE_SOURCE:
                z[k] = _phasor(elem.parameters["amplitude"], elem.parameters["phase_deg"])
            else:
                z[k] = 0j  # DC voltage source is a 0V AC short in small-signal AC

    return ComplexMNASystem(
        matrix=A,
        rhs=z,
        num_nodes=num_nodes,
        frequency_hz=resolved_freq,
        omega_rad_s=omega,
        branch_component_ids=tuple(e.component_id for e in branch_comps),
        branch_index_by_component=branch_index_by_component,
    )


def solve_complex_linear_system(
    matrix: list[list[complex]],
    rhs: list[complex],
    rel_tol: float = 1e-12,
) -> list[complex]:
    """Solve complex A x = z via Gaussian elimination with scaled partial pivoting."""
    n = len(rhs)
    if n == 0:
        return []

    a = [list(row) for row in matrix]
    b = list(rhs)

    scale: list[float] = []
    for i in range(n):
        row_max = max((abs(val) for val in a[i]), default=0.0)
        if row_max == 0.0:
            raise SingularCircuitError("Complex MNA matrix has an all-zero row.")
        scale.append(row_max)

    for k in range(n):
        pivot_row = k
        best_ratio = abs(a[k][k]) / scale[k]
        for i in range(k + 1, n):
            ratio = abs(a[i][k]) / scale[i]
            if ratio > best_ratio:
                best_ratio = ratio
                pivot_row = i

        if pivot_row != k:
            a[k], a[pivot_row] = a[pivot_row], a[k]
            b[k], b[pivot_row] = b[pivot_row], b[k]
            scale[k], scale[pivot_row] = scale[pivot_row], scale[k]

        if abs(a[k][k]) <= rel_tol * scale[k]:
            raise SingularCircuitError(
                "Complex MNA matrix is singular or numerically ill-conditioned."
            )

        pivot = a[k][k]
        for i in range(k + 1, n):
            factor = a[i][k] / pivot
            if factor == 0j:
                continue
            a[i][k] = 0j
            for j in range(k + 1, n):
                a[i][j] -= factor * a[k][j]
            b[i] -= factor * b[k]

    x: list[complex] = [0j] * n
    for i in range(n - 1, -1, -1):
        s = b[i]
        for j in range(i + 1, n):
            s -= a[i][j] * x[j]
        x[i] = s / a[i][i]

    return x


def solve_ac(
    netlist: CanonicalNetlist,
    frequency_hz: float | None = None,
) -> ACAnalysisResult:
    """Solve AC steady-state phasor analysis for a CanonicalNetlist."""
    system = assemble_ac_mna(netlist, frequency_hz=frequency_hz)
    solution = solve_complex_linear_system(system.matrix, system.rhs)

    raw_voltages: dict[int, complex] = {0: 0j}
    for node_idx in range(1, system.num_nodes + 1):
        raw_voltages[node_idx] = solution[node_idx - 1]

    omega = system.omega_rad_s
    raw_currents: dict[str, complex] = {}
    raw_comp_voltages: dict[str, complex] = {}
    raw_powers: dict[str, complex] = {}

    for elem in netlist.elements:
        n0, n1 = elem.nodes
        v_comp = raw_voltages[n0] - raw_voltages[n1]
        ctype = elem.component_type

        if ctype == ComponentType.RESISTOR:
            i_comp = v_comp / elem.parameters["resistance"]
        elif ctype == ComponentType.SWITCH:
            is_closed = elem.parameters.get("initial_state", 0.0) >= 0.5
            i_comp = v_comp * complex(1e6 if is_closed else 0.0, 0.0)
        elif ctype == ComponentType.CAPACITOR:
            i_comp = v_comp * complex(0.0, omega * elem.parameters["capacitance"])
        elif ctype == ComponentType.INDUCTOR:
            i_comp = v_comp * complex(0.0, -1.0 / (omega * elem.parameters["inductance"]))
        elif ctype == ComponentType.DC_CURRENT_SOURCE:
            i_comp = 0j
        elif ctype == ComponentType.AC_CURRENT_SOURCE:
            i_comp = _phasor(elem.parameters["amplitude"], elem.parameters["phase_deg"])
        else:
            b_idx = system.branch_index_by_component[elem.component_id]
            i_comp = solution[b_idx]

        raw_comp_voltages[elem.component_id] = v_comp
        raw_currents[elem.component_id] = i_comp
        raw_powers[elem.component_id] = 0.5 * v_comp * i_comp.conjugate()

    return ACAnalysisResult(
        circuit_id=netlist.circuit_id,
        frequency_hz=system.frequency_hz,
        omega_rad_s=omega,
        node_voltages=MappingProxyType(raw_voltages),
        branch_currents=MappingProxyType(raw_currents),
        component_voltages=MappingProxyType(raw_comp_voltages),
        complex_powers=MappingProxyType(raw_powers),
    )
