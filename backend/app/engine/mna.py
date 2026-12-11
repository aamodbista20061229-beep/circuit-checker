"""Modified Nodal Analysis (MNA) matrix assembly and pure-Python linear solver."""

from dataclasses import dataclass

from app.engine.netlist import CanonicalNetlist
from app.schemas.components import ComponentType


class SingularCircuitError(ValueError):
    """Raised when the MNA system is ungrounded, singular, or ill-conditioned."""


@dataclass(frozen=True)
class MNASystem:
    """Assembled linear MNA system A x = z."""

    matrix: list[list[float]]
    rhs: list[float]
    num_nodes: int
    branch_component_ids: tuple[str, ...]
    branch_index_by_component: dict[str, int]


def assemble_dc_mna(netlist: CanonicalNetlist) -> MNASystem:
    """Assemble the DC steady-state MNA matrix A and RHS vector z."""
    if netlist.ground_node_id is None:
        raise SingularCircuitError(
            f"Circuit '{netlist.circuit_id}' has no ground reference node."
        )

    num_nodes = max((nid for nid in netlist.node_map.values()), default=0)
    voltage_branch_types = {
        ComponentType.DC_VOLTAGE_SOURCE,
        ComponentType.AC_VOLTAGE_SOURCE,
        ComponentType.INDUCTOR,
    }
    branch_comps = [
        elem for elem in netlist.elements if elem.component_type in voltage_branch_types
    ]
    num_branches = len(branch_comps)
    size = num_nodes + num_branches

    A: list[list[float]] = [[0.0] * size for _ in range(size)]
    z: list[float] = [0.0] * size
    branch_index_by_component: dict[str, int] = {
        elem.component_id: num_nodes + idx for idx, elem in enumerate(branch_comps)
    }

    for elem in netlist.elements:
        n0, n1 = elem.nodes
        ctype = elem.component_type

        if ctype == ComponentType.RESISTOR:
            g = 1.0 / elem.parameters["resistance"]
            if n0 > 0:
                A[n0 - 1][n0 - 1] += g
            if n1 > 0:
                A[n1 - 1][n1 - 1] += g
            if n0 > 0 and n1 > 0:
                A[n0 - 1][n1 - 1] -= g
                A[n1 - 1][n0 - 1] -= g

        elif ctype == ComponentType.SWITCH:
            is_closed = elem.parameters.get("initial_state", 0.0) >= 0.5
            g = 1e6 if is_closed else 0.0  # R_on = 1 uOhm when closed, 0 when open
            if g > 0.0:
                if n0 > 0:
                    A[n0 - 1][n0 - 1] += g
                if n1 > 0:
                    A[n1 - 1][n1 - 1] += g
                if n0 > 0 and n1 > 0:
                    A[n0 - 1][n1 - 1] -= g
                    A[n1 - 1][n0 - 1] -= g

        elif ctype in (ComponentType.DC_CURRENT_SOURCE, ComponentType.AC_CURRENT_SOURCE):
            i_dc = (
                elem.parameters["current"]
                if ctype == ComponentType.DC_CURRENT_SOURCE
                else elem.parameters["dc_offset"]
            )
            if n0 > 0:
                z[n0 - 1] -= i_dc
            if n1 > 0:
                z[n1 - 1] += i_dc

        elif ctype in voltage_branch_types:
            k = branch_index_by_component[elem.component_id]
            if n0 > 0:
                A[n0 - 1][k] += 1.0
                A[k][n0 - 1] += 1.0
            if n1 > 0:
                A[n1 - 1][k] -= 1.0
                A[k][n1 - 1] -= 1.0

            if ctype == ComponentType.DC_VOLTAGE_SOURCE:
                z[k] = elem.parameters["voltage"]
            elif ctype == ComponentType.AC_VOLTAGE_SOURCE:
                z[k] = elem.parameters["dc_offset"]
            else:
                z[k] = 0.0  # Inductor is an ideal short circuit in DC steady-state

    return MNASystem(
        matrix=A,
        rhs=z,
        num_nodes=num_nodes,
        branch_component_ids=tuple(e.component_id for e in branch_comps),
        branch_index_by_component=branch_index_by_component,
    )


def solve_linear_system(
    matrix: list[list[float]],
    rhs: list[float],
    rel_tol: float = 1e-12,
) -> list[float]:
    """Solve A x = z via Gaussian elimination with scaled partial pivoting."""
    n = len(rhs)
    if n == 0:
        return []

    a = [list(row) for row in matrix]
    b = list(rhs)

    scale: list[float] = []
    for i in range(n):
        row_max = max((abs(val) for val in a[i]), default=0.0)
        if row_max == 0.0:
            raise SingularCircuitError("MNA matrix has an all-zero row.")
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
                "MNA matrix is singular or numerically ill-conditioned."
            )

        pivot = a[k][k]
        for i in range(k + 1, n):
            factor = a[i][k] / pivot
            if factor == 0.0:
                continue
            a[i][k] = 0.0
            for j in range(k + 1, n):
                a[i][j] -= factor * a[k][j]
            b[i] -= factor * b[k]

    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        s = b[i]
        for j in range(i + 1, n):
            s -= a[i][j] * x[j]
        x[i] = s / a[i][i]

    return x
