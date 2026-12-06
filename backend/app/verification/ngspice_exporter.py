"""Export CanonicalNetlist to deterministic ngspice batch-mode netlists."""

from dataclasses import dataclass
import re

from app.engine.netlist import CanonicalNetlist, NetlistElement
from app.schemas.circuit import AnalysisMode
from app.schemas.components import ComponentType

OUTPUT_FILENAME = "sim_out.dat"


@dataclass(frozen=True)
class NgspiceNetlistBundle:
    """Generated ngspice netlist and metadata mapping back to CanonicalNetlist."""

    netlist_text: str
    mode: AnalysisMode
    node_ids: tuple[int, ...]
    voltage_source_map: dict[str, str]  # spice_name (lowercase) -> component_id
    device_current_map: dict[str, str]  # spice_vector (lowercase) -> component_id
    vector_names: tuple[str, ...]
    output_filename: str = OUTPUT_FILENAME


def _sanitize_spice_id(raw_id: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_]", "_", raw_id)
    return cleaned or "elem"


def _spice_element_name(elem: NetlistElement) -> str:
    prefix_map = {
        ComponentType.RESISTOR: "r",
        ComponentType.CAPACITOR: "c",
        ComponentType.INDUCTOR: "l",
        ComponentType.DC_VOLTAGE_SOURCE: "v",
        ComponentType.AC_VOLTAGE_SOURCE: "v",
        ComponentType.DC_CURRENT_SOURCE: "i",
        ComponentType.AC_CURRENT_SOURCE: "i",
    }
    prefix = prefix_map[elem.component_type]
    return f"{prefix}_{_sanitize_spice_id(elem.component_id)}"


def export_ngspice_netlist(
    netlist: CanonicalNetlist,
    *,
    mode: AnalysisMode,
    frequency_hz: float | None = None,
    t_stop_s: float | None = None,
    t_step_s: float | None = None,
) -> NgspiceNetlistBundle:
    """Convert a CanonicalNetlist into an ngspice-compatible batch netlist."""
    if netlist.ground_node_id is None:
        raise ValueError(
            f"Cannot export ungrounded circuit '{netlist.circuit_id}' to ngspice."
        )

    lines: list[str] = [f"* Circuit Builder verification: {netlist.circuit_id}"]
    voltage_source_map: dict[str, str] = {}
    device_current_map: dict[str, str] = {}
    save_items: list[str] = ["all"]

    for elem in netlist.elements:
        name = _spice_element_name(elem)
        n0, n1 = elem.nodes
        ctype = elem.component_type
        p = elem.parameters

        if ctype == ComponentType.RESISTOR:
            lines.append(f"{name} {n0} {n1} {p['resistance']:.12g}")
        elif ctype == ComponentType.CAPACITOR:
            ic_part = f" IC={p['initial_voltage']:.12g}" if mode == AnalysisMode.TRANSIENT else ""
            lines.append(f"{name} {n0} {n1} {p['capacitance']:.12g}{ic_part}")
        elif ctype == ComponentType.INDUCTOR:
            ic_part = f" IC={p['initial_current']:.12g}" if mode == AnalysisMode.TRANSIENT else ""
            lines.append(f"{name} {n0} {n1} {p['inductance']:.12g}{ic_part}")
        elif ctype == ComponentType.DC_VOLTAGE_SOURCE:
            lines.append(f"{name} {n0} {n1} DC {p['voltage']:.12g}")
            voltage_source_map[name.lower()] = elem.component_id
        elif ctype == ComponentType.DC_CURRENT_SOURCE:
            lines.append(f"{name} {n0} {n1} DC {p['current']:.12g}")
        elif ctype == ComponentType.AC_VOLTAGE_SOURCE:
            if mode == AnalysisMode.DC:
                lines.append(f"{name} {n0} {n1} DC {p['dc_offset']:.12g}")
            elif mode == AnalysisMode.AC:
                lines.append(
                    f"{name} {n0} {n1} DC {p['dc_offset']:.12g} AC {p['amplitude']:.12g} {p['phase_deg']:.12g}"
                )
            else:
                lines.append(
                    f"{name} {n0} {n1} SIN({p['dc_offset']:.12g} {p['amplitude']:.12g} {p['frequency']:.12g} 0 0 {p['phase_deg']:.12g})"
                )
            voltage_source_map[name.lower()] = elem.component_id
        elif ctype == ComponentType.AC_CURRENT_SOURCE:
            if mode == AnalysisMode.DC:
                lines.append(f"{name} {n0} {n1} DC {p['dc_offset']:.12g}")
            elif mode == AnalysisMode.AC:
                lines.append(
                    f"{name} {n0} {n1} DC {p['dc_offset']:.12g} AC {p['amplitude']:.12g} {p['phase_deg']:.12g}"
                )
            else:
                lines.append(
                    f"{name} {n0} {n1} SIN({p['dc_offset']:.12g} {p['amplitude']:.12g} {p['frequency']:.12g} 0 0 {p['phase_deg']:.12g})"
                )

        if mode in (AnalysisMode.DC, AnalysisMode.TRANSIENT) and ctype in (
            ComponentType.RESISTOR,
            ComponentType.CAPACITOR,
            ComponentType.INDUCTOR,
            ComponentType.DC_CURRENT_SOURCE,
            ComponentType.AC_CURRENT_SOURCE,
        ):
            vec = f"@{name.lower()}[i]"
            device_current_map[vec] = elem.component_id
            save_items.append(vec)

    node_ids = tuple(sorted(nid for nid in netlist.node_map.values() if nid > 0))
    vectors: list[str] = [f"v({nid})" for nid in node_ids]
    vectors.extend(f"i({vname})" for vname in sorted(voltage_source_map.keys()))
    if mode in (AnalysisMode.DC, AnalysisMode.TRANSIENT):
        vectors.extend(sorted(device_current_map.keys()))

    if mode in (AnalysisMode.DC, AnalysisMode.TRANSIENT):
        lines.append(f".save {' '.join(save_items)}")

    lines.append(".control")
    lines.append("set wr_vecnames")
    if mode == AnalysisMode.DC:
        lines.append("op")
    elif mode == AnalysisMode.AC:
        if frequency_hz is None or frequency_hz <= 0.0:
            raise ValueError("AC ngspice export requires a positive 'frequency_hz'.")
        lines.append(f"ac lin 1 {frequency_hz:.12g} {frequency_hz:.12g}")
    else:
        if t_stop_s is None or t_step_s is None or t_stop_s <= 0.0 or t_step_s <= 0.0:
            raise ValueError("Transient ngspice export requires positive 't_stop_s' and 't_step_s'.")
        lines.append(f"tran {t_step_s:.12g} {t_stop_s:.12g} uic")

    lines.append(f"wrdata {OUTPUT_FILENAME} {' '.join(vectors)}")
    lines.append(".endc")
    lines.append(".end")

    return NgspiceNetlistBundle(
        netlist_text="\n".join(lines) + "\n",
        mode=mode,
        node_ids=node_ids,
        voltage_source_map=voltage_source_map,
        device_current_map=device_current_map,
        vector_names=tuple(vectors),
    )
