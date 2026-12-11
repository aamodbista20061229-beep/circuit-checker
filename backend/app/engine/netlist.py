"""Deterministic, deeply immutable canonical internal netlist generator."""

from collections.abc import Mapping
from dataclasses import dataclass
from types import MappingProxyType

from app.engine.graph import ElectricalGraph
from app.engine.validation import ValidationResult
from app.schemas.circuit import AnalysisMode, CircuitDocument
from app.schemas.components import (
    ACCurrentSourceComponent,
    ACVoltageSourceComponent,
    CapacitorComponent,
    Component,
    ComponentType,
    DCCurrentSourceComponent,
    DCVoltageSourceComponent,
    InductorComponent,
    ResistorComponent,
    SwitchComponent,
)


@dataclass(frozen=True)
class SwitchEventData:
    time_s: float
    target_state: str  # "open" or "closed"


@dataclass(frozen=True)
class NetlistElement:
    """Immutable canonical netlist element representing one non-ground component."""

    component_id: str
    designator: str
    component_type: ComponentType
    nodes: tuple[int, int]
    parameters: Mapping[str, float]
    switch_events: tuple[SwitchEventData, ...] = ()


@dataclass(frozen=True)
class CanonicalNetlist:
    """Immutable, deterministic canonical internal netlist for a validated circuit."""

    circuit_id: str
    analysis_mode: AnalysisMode
    node_map: Mapping[str, int]
    ground_node_id: str | None
    elements: tuple[NetlistElement, ...]


def _extract_parameters(comp: Component) -> dict[str, float]:
    if isinstance(comp, ResistorComponent):
        return {"resistance": comp.parameters.resistance}
    if isinstance(comp, CapacitorComponent):
        return {
            "capacitance": comp.parameters.capacitance,
            "initial_voltage": comp.parameters.initial_voltage,
        }
    if isinstance(comp, InductorComponent):
        return {
            "inductance": comp.parameters.inductance,
            "initial_current": comp.parameters.initial_current,
        }
    if isinstance(comp, DCVoltageSourceComponent):
        return {"voltage": comp.parameters.voltage}
    if isinstance(comp, ACVoltageSourceComponent):
        return {
            "amplitude": comp.parameters.amplitude,
            "frequency": comp.parameters.frequency,
            "phase_deg": comp.parameters.phase_deg,
            "dc_offset": comp.parameters.dc_offset,
        }
    if isinstance(comp, DCCurrentSourceComponent):
        return {"current": comp.parameters.current}
    if isinstance(comp, ACCurrentSourceComponent):
        return {
            "amplitude": comp.parameters.amplitude,
            "frequency": comp.parameters.frequency,
            "phase_deg": comp.parameters.phase_deg,
            "dc_offset": comp.parameters.dc_offset,
        }
    if isinstance(comp, SwitchComponent):
        # State: 1.0 for closed, 0.0 for open
        # Store events as serialized metadata or event counts
        return {
            "initial_state": 1.0 if comp.parameters.initial_state == "closed" else 0.0,
            "event_count": float(len(comp.parameters.events)),
        }
    raise TypeError(f"Unsupported component type for netlist element: {comp.type}")


def generate_canonical_netlist(
    circuit: CircuitDocument,
    graph: ElectricalGraph,
    validation: ValidationResult,
) -> CanonicalNetlist:
    """Generate a deterministic, deeply immutable CanonicalNetlist."""
    if not validation.is_valid:
        codes = ", ".join(err.code for err in validation.errors)
        raise ValueError(
            f"Cannot generate netlist for invalid circuit '{circuit.circuit_id}': {codes}"
        )

    primary_ground: str | None = (
        graph.ground_node_ids[0] if graph.ground_node_ids else None
    )

    raw_node_map: dict[str, int] = {}
    if primary_ground is not None:
        raw_node_map[primary_ground] = 0

    next_id = 1
    for node_id in sorted(graph.nodes.keys()):
        if node_id == primary_ground:
            continue
        raw_node_map[node_id] = next_id
        next_id += 1

    elements: list[NetlistElement] = []
    non_ground = sorted(
        (c for c in circuit.components if c.type != ComponentType.GROUND),
        key=lambda c: (c.type.value, c.designator, c.id),
    )

    for comp in non_ground:
        n0_str, n1_str = graph.get_component_nodes(
            comp.id, [t.id for t in comp.terminals]
        )
        switch_events: tuple[SwitchEventData, ...] = ()
        if isinstance(comp, SwitchComponent) and comp.parameters.events:
            switch_events = tuple(
                SwitchEventData(time_s=float(ev.time_s), target_state=ev.target_state)
                for ev in comp.parameters.events
            )

        elements.append(
            NetlistElement(
                component_id=comp.id,
                designator=comp.designator,
                component_type=comp.type,
                nodes=(raw_node_map[n0_str], raw_node_map[n1_str]),
                parameters=MappingProxyType(_extract_parameters(comp)),
                switch_events=switch_events,
            )
        )

    return CanonicalNetlist(
        circuit_id=circuit.circuit_id,
        analysis_mode=circuit.analysis.mode,
        node_map=MappingProxyType(raw_node_map),
        ground_node_id=primary_ground,
        elements=tuple(elements),
    )
