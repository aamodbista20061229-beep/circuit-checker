"""DC operating-point solver consuming CanonicalNetlist."""

from collections.abc import Mapping
from dataclasses import dataclass
from types import MappingProxyType

from app.engine.mna import assemble_dc_mna, solve_linear_system
from app.engine.netlist import CanonicalNetlist
from app.schemas.components import ComponentType


@dataclass(frozen=True)
class DCAnalysisResult:
    """Deeply immutable DC operating-point analysis results in SI units."""

    circuit_id: str
    node_voltages: Mapping[int, float]
    branch_currents: Mapping[str, float]
    component_voltages: Mapping[str, float]
    component_powers: Mapping[str, float]


def solve_dc(netlist: CanonicalNetlist) -> DCAnalysisResult:
    """Solve DC operating point for a CanonicalNetlist using passive sign convention."""
    system = assemble_dc_mna(netlist)
    solution = solve_linear_system(system.matrix, system.rhs)

    raw_voltages: dict[int, float] = {0: 0.0}
    for node_idx in range(1, system.num_nodes + 1):
        raw_voltages[node_idx] = solution[node_idx - 1]

    raw_currents: dict[str, float] = {}
    raw_comp_voltages: dict[str, float] = {}
    raw_powers: dict[str, float] = {}

    for elem in netlist.elements:
        n0, n1 = elem.nodes
        v_comp = raw_voltages[n0] - raw_voltages[n1]
        ctype = elem.component_type

        if ctype == ComponentType.RESISTOR:
            i_comp = v_comp / elem.parameters["resistance"]
        elif ctype == ComponentType.SWITCH:
            is_closed = elem.parameters.get("initial_state", 0.0) >= 0.5
            i_comp = v_comp * (1e6 if is_closed else 0.0)
        elif ctype == ComponentType.CAPACITOR:
            i_comp = 0.0
        elif ctype == ComponentType.DC_CURRENT_SOURCE:
            i_comp = elem.parameters["current"]
        elif ctype == ComponentType.AC_CURRENT_SOURCE:
            i_comp = elem.parameters["dc_offset"]
        else:
            # Voltage sources and DC-shorted inductors: MNA unknown I_b enters n0,
            # matching the passive sign convention directly.
            b_idx = system.branch_index_by_component[elem.component_id]
            i_comp = solution[b_idx]

        raw_comp_voltages[elem.component_id] = v_comp
        raw_currents[elem.component_id] = i_comp
        raw_powers[elem.component_id] = v_comp * i_comp

    return DCAnalysisResult(
        circuit_id=netlist.circuit_id,
        node_voltages=MappingProxyType(raw_voltages),
        branch_currents=MappingProxyType(raw_currents),
        component_voltages=MappingProxyType(raw_comp_voltages),
        component_powers=MappingProxyType(raw_powers),
    )
