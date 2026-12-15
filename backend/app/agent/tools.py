"""Implementation of the 22 typed domain tools for the Circuit Builder AI Agent."""

import math
import time
import uuid
from typing import Any, Dict
from pydantic import BaseModel

from app.agent.types import (
    AddComponentInput, AddComponentOutput,
    ModifyComponentInput, ModifyComponentOutput,
    RemoveComponentInput, RemoveComponentOutput,
    RotateComponentInput, RotateComponentOutput,
    ConnectTerminalsInput, ConnectTerminalsOutput,
    AddJunctionInput, AddJunctionOutput,
    ConnectToJunctionInput, ConnectToJunctionOutput,
    RemoveWireInput, RemoveWireOutput,
    ClearCircuitInput, ClearCircuitOutput,
    UpdateAnalysisSettingsInput, UpdateAnalysisSettingsOutput,
    CreateSnapshotInput, CreateSnapshotOutput,
    RestoreSnapshotInput, RestoreSnapshotOutput,
    CalculateComponentValueInput, CalculateComponentValueOutput,
    ComponentFormula,
    GetCircuitTopologyInput, GetCircuitTopologyOutput,
    GetComponentDetailsInput, GetComponentDetailsOutput,
    GetNodeConnectionsInput, GetNodeConnectionsOutput,
    ListComponentsInput, ListComponentsOutput,
    FindSubcircuitsInput, FindSubcircuitsOutput,
    ValidateCircuitInput, ValidateCircuitOutput,
    RunSimulationInput, RunSimulationOutput,
    InspectSimulationResultsInput, InspectSimulationResultsOutput,
    EvaluateDesignObjectiveInput, EvaluateDesignObjectiveOutput,
)
from app.agent.working_copy import WorkingCopy
from app.engine.graph import build_electrical_graph
from app.engine.validation import validate_circuit
from app.schemas.circuit import (
    AnalysisConfig,
    AnalysisMode,
    Junction,
    JunctionEndpointRef,
    TerminalEndpointRef,
    WireConnection,
)
from app.schemas.components import (
    ACCurrentSourceComponent,
    ACCurrentSourceParams,
    ACVoltageSourceComponent,
    ACVoltageSourceParams,
    CapacitorComponent,
    CapacitorParams,
    Component,
    ComponentType,
    DCCurrentSourceComponent,
    DCCurrentSourceParams,
    DCVoltageSourceComponent,
    DCVoltageSourceParams,
    GroundComponent,
    GroundParams,
    InductorComponent,
    InductorParams,
    Position,
    ResistorComponent,
    ResistorParams,
    SwitchComponent,
    SwitchParams,
    Terminal,
    VisualMetadata,
)
from app.services.simulation_service import run_simulation


# Standard EIA decade multiplier bases
E24_VALUES = [
    1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0,
    3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1,
]

E96_VALUES = [
    1.00, 1.02, 1.05, 1.07, 1.10, 1.13, 1.15, 1.18, 1.21, 1.24, 1.27, 1.30,
    1.33, 1.37, 1.40, 1.43, 1.47, 1.50, 1.54, 1.58, 1.62, 1.65, 1.69, 1.74,
    1.78, 1.82, 1.87, 1.91, 1.96, 2.00, 2.05, 2.10, 2.15, 2.21, 2.26, 2.32,
    2.37, 2.43, 2.49, 2.55, 2.61, 2.67, 2.74, 2.80, 2.87, 2.94, 3.01, 3.09,
    3.16, 3.24, 3.32, 3.40, 3.48, 3.57, 3.65, 3.74, 3.83, 3.92, 4.02, 4.12,
    4.22, 4.32, 4.42, 4.53, 4.64, 4.75, 4.87, 4.99, 5.11, 5.23, 5.36, 5.49,
    5.62, 5.76, 5.90, 6.04, 6.19, 6.34, 6.49, 6.65, 6.81, 6.98, 7.15, 7.32,
    7.50, 7.68, 7.87, 8.06, 8.25, 8.45, 8.66, 8.87, 9.09, 9.31, 9.53, 9.76,
]


def _find_nearest_standard_value(val: float, series: list[float]) -> float:
    """Find the closest EIA standard value in the specified series across any decade."""
    if val <= 0:
        return val
    decade = 10 ** math.floor(math.log10(val))
    normalized = val / decade
    closest_base = min(series, key=lambda b: abs(b - normalized))
    return round(closest_base * decade, 6)


class ToolRegistry:
    """Execution dispatcher for the 22 agent tools operating on a WorkingCopy."""

    @staticmethod
    def add_component(wc: WorkingCopy, params: AddComponentInput) -> AddComponentOutput:
        cid = f"comp_{uuid.uuid4().hex[:8]}"
        doc = wc.circuit_doc

        # Determine terminals
        if params.type == ComponentType.GROUND:
            terminals = [Terminal(id="t1", name="GND", order=0)]
        else:
            terminals = [
                Terminal(id="t1", name="1", order=0),
                Terminal(id="t2", name="2", order=1),
            ]

        visual = VisualMetadata(
            position=Position(x=params.x, y=params.y),
            rotation=float(params.rotation),
            label_visible=True,
        )

        p = params.parameters or {}
        comp: Component
        if params.type == ComponentType.RESISTOR:
            comp = ResistorComponent(
                id=cid,
                designator=params.name,
                terminals=terminals,
                visual=visual,
                parameters=ResistorParams(resistance=float(p.get("resistance", 1000.0))),
            )
        elif params.type == ComponentType.CAPACITOR:
            comp = CapacitorComponent(
                id=cid,
                designator=params.name,
                terminals=terminals,
                visual=visual,
                parameters=CapacitorParams(
                    capacitance=float(p.get("capacitance", 1e-6)),
                    initial_voltage=float(p.get("initial_voltage", 0.0)),
                ),
            )
        elif params.type == ComponentType.INDUCTOR:
            comp = InductorComponent(
                id=cid,
                designator=params.name,
                terminals=terminals,
                visual=visual,
                parameters=InductorParams(
                    inductance=float(p.get("inductance", 1e-3)),
                    initial_current=float(p.get("initial_current", 0.0)),
                ),
            )
        elif params.type == ComponentType.DC_VOLTAGE_SOURCE:
            comp = DCVoltageSourceComponent(
                id=cid,
                designator=params.name,
                terminals=terminals,
                visual=visual,
                parameters=DCVoltageSourceParams(voltage=float(p.get("voltage", 5.0))),
            )
        elif params.type == ComponentType.AC_VOLTAGE_SOURCE:
            comp = ACVoltageSourceComponent(
                id=cid,
                designator=params.name,
                terminals=terminals,
                visual=visual,
                parameters=ACVoltageSourceParams(
                    amplitude=float(p.get("amplitude", 5.0)),
                    frequency=float(p.get("frequency", 1000.0)),
                    phase_deg=float(p.get("phase_deg", 0.0)),
                    dc_offset=float(p.get("dc_offset", 0.0)),
                ),
            )
        elif params.type == ComponentType.DC_CURRENT_SOURCE:
            comp = DCCurrentSourceComponent(
                id=cid,
                designator=params.name,
                terminals=terminals,
                visual=visual,
                parameters=DCCurrentSourceParams(current=float(p.get("current", 0.001))),
            )
        elif params.type == ComponentType.AC_CURRENT_SOURCE:
            comp = ACCurrentSourceComponent(
                id=cid,
                designator=params.name,
                terminals=terminals,
                visual=visual,
                parameters=ACCurrentSourceParams(
                    amplitude=float(p.get("amplitude", 0.001)),
                    frequency=float(p.get("frequency", 1000.0)),
                    phase_deg=float(p.get("phase_deg", 0.0)),
                    dc_offset=float(p.get("dc_offset", 0.0)),
                ),
            )
        elif params.type == ComponentType.SWITCH:
            comp = SwitchComponent(
                id=cid,
                designator=params.name,
                terminals=terminals,
                visual=visual,
                parameters=SwitchParams(
                    initial_state=p.get("initial_state", "open"),
                    events=p.get("events", []),
                ),
            )
        elif params.type == ComponentType.GROUND:
            comp = GroundComponent(
                id=cid,
                designator=params.name or "GND",
                terminals=terminals,
                visual=visual,
                parameters=GroundParams(),
            )
        else:
            raise ValueError(f"Unsupported component type '{params.type}'.")

        doc.components.append(comp)
        wc.mark_mutated()

        return AddComponentOutput(
            component_id=cid,
            designator=comp.designator,
            type=comp.type,
            terminals=[t.id for t in comp.terminals],
            position={"x": params.x, "y": params.y},
        )

    @staticmethod
    def modify_component(wc: WorkingCopy, params: ModifyComponentInput) -> ModifyComponentOutput:
        doc = wc.circuit_doc
        comp = next((c for c in doc.components if c.id == params.component_id), None)
        if comp is None:
            raise ValueError(f"Component '{params.component_id}' was not found.")

        p = params.parameters
        if comp.type == ComponentType.RESISTOR and "resistance" in p:
            comp.parameters.resistance = float(p["resistance"])
        elif comp.type == ComponentType.CAPACITOR:
            if "capacitance" in p:
                comp.parameters.capacitance = float(p["capacitance"])
            if "initial_voltage" in p:
                comp.parameters.initial_voltage = float(p["initial_voltage"])
        elif comp.type == ComponentType.INDUCTOR:
            if "inductance" in p:
                comp.parameters.inductance = float(p["inductance"])
            if "initial_current" in p:
                comp.parameters.initial_current = float(p["initial_current"])
        elif comp.type == ComponentType.DC_VOLTAGE_SOURCE and "voltage" in p:
            comp.parameters.voltage = float(p["voltage"])
        elif comp.type == ComponentType.AC_VOLTAGE_SOURCE:
            if "amplitude" in p:
                comp.parameters.amplitude = float(p["amplitude"])
            if "frequency" in p:
                comp.parameters.frequency = float(p["frequency"])
            if "phase_deg" in p:
                comp.parameters.phase_deg = float(p["phase_deg"])
            if "dc_offset" in p:
                comp.parameters.dc_offset = float(p["dc_offset"])
        elif comp.type == ComponentType.DC_CURRENT_SOURCE and "current" in p:
            comp.parameters.current = float(p["current"])
        elif comp.type == ComponentType.AC_CURRENT_SOURCE:
            if "amplitude" in p:
                comp.parameters.amplitude = float(p["amplitude"])
            if "frequency" in p:
                comp.parameters.frequency = float(p["frequency"])
            if "phase_deg" in p:
                comp.parameters.phase_deg = float(p["phase_deg"])
            if "dc_offset" in p:
                comp.parameters.dc_offset = float(p["dc_offset"])
        elif comp.type == ComponentType.SWITCH:
            if "initial_state" in p:
                comp.parameters.initial_state = p["initial_state"]
            if "events" in p:
                comp.parameters.events = p["events"]

        wc.mark_mutated()
        return ModifyComponentOutput(
            component_id=comp.id,
            parameters=comp.parameters.model_dump(),
        )

    @staticmethod
    def remove_component(wc: WorkingCopy, params: RemoveComponentInput) -> RemoveComponentOutput:
        doc = wc.circuit_doc
        comp = next((c for c in doc.components if c.id == params.component_id), None)
        if comp is None:
            raise ValueError(f"Component '{params.component_id}' was not found.")

        doc.components = [c for c in doc.components if c.id != params.component_id]

        # Automatic cleanup of incident connections
        removed_wires: list[str] = []
        remaining_wires: list[WireConnection] = []
        for conn in doc.connections:
            src_match = (
                isinstance(conn.source, TerminalEndpointRef)
                and conn.source.component_id == params.component_id
            )
            tgt_match = (
                isinstance(conn.target, TerminalEndpointRef)
                and conn.target.component_id == params.component_id
            )
            if src_match or tgt_match:
                removed_wires.append(conn.id)
            else:
                remaining_wires.append(conn)

        doc.connections = remaining_wires
        wc.mark_mutated()

        return RemoveComponentOutput(
            removed_component_id=params.component_id,
            removed_connection_ids=removed_wires,
        )

    @staticmethod
    def rotate_component(wc: WorkingCopy, params: RotateComponentInput) -> RotateComponentOutput:
        doc = wc.circuit_doc
        comp = next((c for c in doc.components if c.id == params.component_id), None)
        if comp is None:
            raise ValueError(f"Component '{params.component_id}' was not found.")

        if comp.visual is None:
            comp.visual = VisualMetadata(position=Position(x=0.0, y=0.0), rotation=0.0)

        comp.visual.rotation = float(params.rotation_deg)
        wc.mark_mutated()

        return RotateComponentOutput(
            component_id=comp.id,
            rotation_deg=params.rotation_deg,
        )

    @staticmethod
    def connect_terminals(wc: WorkingCopy, params: ConnectTerminalsInput) -> ConnectTerminalsOutput:
        doc = wc.circuit_doc
        src_comp = next((c for c in doc.components if c.id == params.source_component_id), None)
        if src_comp is None:
            raise ValueError(f"Source component '{params.source_component_id}' not found.")
        tgt_comp = next((c for c in doc.components if c.id == params.target_component_id), None)
        if tgt_comp is None:
            raise ValueError(f"Target component '{params.target_component_id}' not found.")

        if not any(t.id == params.source_terminal_id for t in src_comp.terminals):
            raise ValueError(f"Source terminal '{params.source_terminal_id}' not found on '{src_comp.id}'.")
        if not any(t.id == params.target_terminal_id for t in tgt_comp.terminals):
            raise ValueError(f"Target terminal '{params.target_terminal_id}' not found on '{tgt_comp.id}'.")

        wid = f"wire_{uuid.uuid4().hex[:8]}"
        conn = WireConnection(
            id=wid,
            source=TerminalEndpointRef(
                component_id=params.source_component_id,
                terminal_id=params.source_terminal_id,
            ),
            target=TerminalEndpointRef(
                component_id=params.target_component_id,
                terminal_id=params.target_terminal_id,
            ),
            waypoints=[],
        )
        doc.connections.append(conn)
        wc.mark_mutated()

        return ConnectTerminalsOutput(
            connection_id=wid,
            source=f"{params.source_component_id}.{params.source_terminal_id}",
            target=f"{params.target_component_id}.{params.target_terminal_id}",
        )

    @staticmethod
    def add_junction(wc: WorkingCopy, params: AddJunctionInput) -> AddJunctionOutput:
        doc = wc.circuit_doc
        jid = f"junc_{uuid.uuid4().hex[:8]}"
        junc = Junction(
            id=jid,
            position=Position(x=params.x, y=params.y),
        )
        doc.junctions.append(junc)
        wc.mark_mutated()

        return AddJunctionOutput(
            junction_id=jid,
            position={"x": params.x, "y": params.y},
        )

    @staticmethod
    def connect_to_junction(wc: WorkingCopy, params: ConnectToJunctionInput) -> ConnectToJunctionOutput:
        doc = wc.circuit_doc
        junc = next((j for j in doc.junctions if j.id == params.target_junction_id), None)
        if junc is None:
            raise ValueError(f"Target junction '{params.target_junction_id}' not found.")

        wid = f"wire_{uuid.uuid4().hex[:8]}"
        source_ref: Any
        if params.endpoint_component_id and params.endpoint_terminal_id:
            comp = next((c for c in doc.components if c.id == params.endpoint_component_id), None)
            if comp is None:
                raise ValueError(f"Component '{params.endpoint_component_id}' not found.")
            if not any(t.id == params.endpoint_terminal_id for t in comp.terminals):
                raise ValueError(f"Terminal '{params.endpoint_terminal_id}' not found on '{comp.id}'.")
            source_ref = TerminalEndpointRef(
                component_id=params.endpoint_component_id,
                terminal_id=params.endpoint_terminal_id,
            )
            src_str = f"{params.endpoint_component_id}.{params.endpoint_terminal_id}"
        elif params.endpoint_junction_id:
            other_j = next((j for j in doc.junctions if j.id == params.endpoint_junction_id), None)
            if other_j is None:
                raise ValueError(f"Source junction '{params.endpoint_junction_id}' not found.")
            source_ref = JunctionEndpointRef(junction_id=params.endpoint_junction_id)
            src_str = params.endpoint_junction_id
        else:
            raise ValueError("Must provide either endpoint component+terminal or endpoint junction ID.")

        conn = WireConnection(
            id=wid,
            source=source_ref,
            target=JunctionEndpointRef(junction_id=params.target_junction_id),
            waypoints=[],
        )
        doc.connections.append(conn)
        wc.mark_mutated()

        return ConnectToJunctionOutput(
            connection_id=wid,
            source=src_str,
            target_junction_id=params.target_junction_id,
        )

    @staticmethod
    def remove_wire(wc: WorkingCopy, params: RemoveWireInput) -> RemoveWireOutput:
        doc = wc.circuit_doc
        conn = next((c for c in doc.connections if c.id == params.connection_id), None)
        if conn is None:
            raise ValueError(f"Wire connection '{params.connection_id}' not found.")

        doc.connections = [c for c in doc.connections if c.id != params.connection_id]
        wc.mark_mutated()

        return RemoveWireOutput(removed_connection_id=params.connection_id)

    @staticmethod
    def clear_circuit(wc: WorkingCopy, params: ClearCircuitInput) -> ClearCircuitOutput:
        doc = wc.circuit_doc
        prior = len(doc.components)
        doc.components.clear()
        doc.connections.clear()
        doc.junctions.clear()
        wc.mark_mutated()

        return ClearCircuitOutput(cleared=True, prior_component_count=prior)

    @staticmethod
    def update_analysis_settings(wc: WorkingCopy, params: UpdateAnalysisSettingsInput) -> UpdateAnalysisSettingsOutput:
        doc = wc.circuit_doc
        doc.analysis = AnalysisConfig(
            mode=params.mode,
            ac_frequency_hz=params.ac_frequency_hz,
            t_stop_s=params.t_stop_s,
            t_step_s=params.t_step_s,
        )
        wc.mark_mutated()

        return UpdateAnalysisSettingsOutput(analysis=doc.analysis.model_dump())

    @staticmethod
    def create_snapshot(wc: WorkingCopy, params: CreateSnapshotInput) -> CreateSnapshotOutput:
        wc.create_snapshot(params.label)
        return CreateSnapshotOutput(
            label=params.label,
            component_count=len(wc.circuit_doc.components),
        )

    @staticmethod
    def restore_snapshot(wc: WorkingCopy, params: RestoreSnapshotInput) -> RestoreSnapshotOutput:
        ok = wc.restore_snapshot(params.label)
        if not ok:
            raise ValueError(f"Snapshot with label '{params.label}' was not found.")
        return RestoreSnapshotOutput(restored=True, label=params.label)

    @staticmethod
    def calculate_component_value(wc: WorkingCopy, params: CalculateComponentValueInput) -> CalculateComponentValueOutput:
        raw_k = params.knowns or {}
        norm_k = {k.lower().replace("_", ""): float(v) for k, v in raw_k.items()}
        target = (params.target or "").lower().strip()
        theoretical: float
        unit: str = ""

        if params.formula == ComponentFormula.VOLTAGE_DIVIDER:
            # Vout = Vin * R2 / (R1 + R2)
            vin = norm_k.get("vin", 0.0)
            vout = norm_k.get("vout", 0.0)
            r1 = norm_k.get("r1", 0.0)
            r2 = norm_k.get("r2", 0.0)

            if target in ("r2", "") and vin and vout and r1:
                theoretical = (vout * r1) / (vin - vout)
                unit = "ohms"
                target = "r2"
            elif target == "r1" and vin and vout and r2:
                theoretical = (r2 * (vin - vout)) / vout
                unit = "ohms"
            elif target in ("vout", "voltage") and vin and r1 and r2:
                theoretical = vin * (r2 / (r1 + r2))
                unit = "volts"
            elif vin and vout and r1:
                theoretical = (vout * r1) / (vin - vout)
                unit = "ohms"
                target = "r2"
            else:
                raise ValueError(f"Insufficient inputs or unknown target '{params.target}' for voltage divider.")

        elif params.formula == ComponentFormula.RC_CUTOFF:
            # fc = 1 / (2 * pi * R * C)
            fc = norm_k.get("frequencyhz") or norm_k.get("cutoffhz") or norm_k.get("frequency") or norm_k.get("fc")
            c = norm_k.get("capacitancef") or norm_k.get("capacitance") or norm_k.get("c")
            r = norm_k.get("resistanceohms") or norm_k.get("resistance") or norm_k.get("r")

            if (target in ("resistance", "r", "r2", "") and fc and c) or (fc and c and not r):
                theoretical = 1.0 / (2.0 * math.pi * fc * c)
                unit = "ohms"
                target = "resistance"
            elif (target in ("capacitance", "c") and fc and r) or (fc and r and not c):
                theoretical = 1.0 / (2.0 * math.pi * fc * r)
                unit = "farads"
                target = "capacitance"
            elif (target in ("frequency", "fc", "frequency_hz") and r and c) or (r and c and not fc):
                theoretical = 1.0 / (2.0 * math.pi * r * c)
                unit = "hertz"
                target = "frequency"
            else:
                raise ValueError(f"Insufficient inputs or unknown target '{params.target}' for RC cutoff.")

        elif params.formula == ComponentFormula.RL_CUTOFF:
            # fc = R / (2 * pi * L)
            fc = norm_k.get("frequencyhz") or norm_k.get("cutoffhz") or norm_k.get("frequency") or norm_k.get("fc")
            l = norm_k.get("inductanceh") or norm_k.get("inductance") or norm_k.get("l")
            r = norm_k.get("resistanceohms") or norm_k.get("resistance") or norm_k.get("r")

            if (target in ("resistance", "r", "r2", "") and fc and l) or (fc and l and not r):
                theoretical = 2.0 * math.pi * fc * l
                unit = "ohms"
                target = "resistance"
            elif (target in ("inductance", "l") and fc and r) or (fc and r and not l):
                theoretical = r / (2.0 * math.pi * fc)
                unit = "henries"
                target = "inductance"
            else:
                raise ValueError(f"Insufficient inputs or unknown target '{params.target}' for RL cutoff.")

        elif params.formula == ComponentFormula.RLC_RESONANT_FREQ:
            f0 = norm_k.get("frequencyhz") or norm_k.get("cutoffhz") or norm_k.get("frequency") or norm_k.get("f0")
            l = norm_k.get("inductanceh") or norm_k.get("inductance") or norm_k.get("l")
            c = norm_k.get("capacitancef") or norm_k.get("capacitance") or norm_k.get("c")

            if target in ("capacitance", "c") and f0 and l:
                theoretical = 1.0 / ((2.0 * math.pi * f0) ** 2 * l)
                unit = "farads"
            elif target in ("inductance", "l") and f0 and c:
                theoretical = 1.0 / ((2.0 * math.pi * f0) ** 2 * c)
                unit = "henries"
            elif l and c:
                theoretical = 1.0 / (2.0 * math.pi * math.sqrt(l * c))
                unit = "hertz"
                target = "frequency"
            else:
                raise ValueError(f"Insufficient inputs for RLC resonant frequency.")

        elif params.formula == ComponentFormula.OHMS_LAW:
            v = norm_k.get("voltage") or norm_k.get("v")
            i = norm_k.get("current") or norm_k.get("i")
            r = norm_k.get("resistance") or norm_k.get("r")

            if target in ("voltage", "v") and i and r:
                theoretical = i * r
                unit = "volts"
            elif target in ("current", "i") and v and r:
                theoretical = v / r
                unit = "amperes"
            elif (target in ("resistance", "r", "r2", "") and v and i) or (v and i and not r):
                theoretical = v / i
                unit = "ohms"
                target = "resistance"
            else:
                raise ValueError(f"Insufficient inputs or unknown target '{params.target}' for Ohm's law.")
        else:
            raise ValueError(f"Unknown formula '{params.formula}'.")

        e24 = _find_nearest_standard_value(theoretical, E24_VALUES)
        e96 = _find_nearest_standard_value(theoretical, E96_VALUES)

        return CalculateComponentValueOutput(
            target=target or params.target,
            theoretical_value=round(theoretical, 6),
            standard_e24_value=e24,
            standard_e96_value=e96,
            unit=unit,
        )

    @staticmethod
    def get_circuit_topology(wc: WorkingCopy, params: GetCircuitTopologyInput) -> GetCircuitTopologyOutput:
        doc = wc.circuit_doc
        graph = build_electrical_graph(doc)

        nodes_list = []
        for n in graph.nodes.values():
            nodes_list.append({
                "node_id": n.id,
                "is_ground": n.is_ground,
                "terminals": [f"{tk.component_id}.{tk.terminal_id}" for tk in n.terminals],
                "junctions": list(n.junction_ids),
            })

        ground_comp_ids = {c.id for c in doc.components if c.type == ComponentType.GROUND}
        floating: list[str] = []
        for n in graph.nodes.values():
            if len(n.terminals) == 1:
                tk = n.terminals[0]
                if tk.component_id not in ground_comp_ids:
                    floating.append(f"{tk.component_id}.{tk.terminal_id}")
        floating.sort()

        return GetCircuitTopologyOutput(
            node_count=len(graph.nodes),
            nodes=nodes_list,
            ground_node=graph.ground_node_ids[0] if graph.ground_node_ids else None,
            floating_terminals=floating,
        )

    @staticmethod
    def get_component_details(wc: WorkingCopy, params: GetComponentDetailsInput) -> GetComponentDetailsOutput:
        doc = wc.circuit_doc
        comp = next((c for c in doc.components if c.id == params.component_id), None)
        if comp is None:
            raise ValueError(f"Component '{params.component_id}' was not found.")

        wires = []
        for conn in doc.connections:
            if (isinstance(conn.source, TerminalEndpointRef) and conn.source.component_id == comp.id) or \
               (isinstance(conn.target, TerminalEndpointRef) and conn.target.component_id == comp.id):
                wires.append(conn.id)

        pos = comp.visual.position if comp.visual else Position(x=0.0, y=0.0)
        rot = comp.visual.rotation if comp.visual else 0.0

        return GetComponentDetailsOutput(
            id=comp.id,
            designator=comp.designator,
            type=comp.type,
            parameters=comp.parameters.model_dump(),
            position={"x": pos.x, "y": pos.y},
            rotation=rot,
            terminals=[t.model_dump() for t in comp.terminals],
            connected_wires=wires,
        )

    @staticmethod
    def get_node_connections(wc: WorkingCopy, params: GetNodeConnectionsInput) -> GetNodeConnectionsOutput:
        doc = wc.circuit_doc
        graph = build_electrical_graph(doc)
        node = graph.nodes.get(params.node_id)
        if node is None:
            raise ValueError(f"Electrical node '{params.node_id}' does not exist.")

        return GetNodeConnectionsOutput(
            node_id=node.id,
            terminals=[f"{tk.component_id}.{tk.terminal_id}" for tk in node.terminals],
            junctions=list(node.junction_ids),
            is_ground=node.is_ground,
        )

    @staticmethod
    def list_components(wc: WorkingCopy, params: ListComponentsInput) -> ListComponentsOutput:
        doc = wc.circuit_doc
        comps = doc.components
        if params.type_filter:
            comps = [c for c in comps if c.type == params.type_filter]

        result = [
            {
                "id": c.id,
                "designator": c.designator,
                "type": c.type,
                "parameters": c.parameters.model_dump(),
            }
            for c in comps
        ]
        return ListComponentsOutput(total_count=len(result), components=result)

    @staticmethod
    def find_subcircuits(wc: WorkingCopy, params: FindSubcircuitsInput) -> FindSubcircuitsOutput:
        doc = wc.circuit_doc
        graph = build_electrical_graph(doc)
        # Groups of component IDs by connected components
        subcircuits: list[list[str]] = []
        visited_nodes: set[str] = set()

        for node_id, node in graph.nodes.items():
            if node_id in visited_nodes:
                continue
            group: list[str] = []
            queue = [node]
            visited_nodes.add(node_id)
            while queue:
                curr = queue.pop(0)
                for tk in curr.terminals:
                    if tk.component_id not in group:
                        group.append(tk.component_id)
                        # Add all other nodes that this component connects to
                        for other_tk, other_nid in graph.terminal_to_node.items():
                            if other_tk.component_id == tk.component_id and other_nid not in visited_nodes:
                                visited_nodes.add(other_nid)
                                queue.append(graph.nodes[other_nid])
            if group:
                subcircuits.append(sorted(group))

        return FindSubcircuitsOutput(
            subcircuit_count=len(subcircuits),
            subcircuits=subcircuits,
        )

    @staticmethod
    def validate_circuit(wc: WorkingCopy, params: ValidateCircuitInput) -> ValidateCircuitOutput:
        doc = wc.circuit_doc
        graph = build_electrical_graph(doc)
        res = validate_circuit(doc, graph)

        diag_dicts = [
            {
                "code": d.code,
                "severity": d.severity.value,
                "message": d.message,
                "component_ids": list(d.component_ids),
                "node_ids": list(d.node_ids),
            }
            for d in res.diagnostics
        ]
        readiness_dict = {
            "dc": res.readiness.dc,
            "ac": res.readiness.ac,
            "transient": res.readiness.transient,
        }

        return ValidateCircuitOutput(
            is_valid=res.is_valid,
            diagnostics=diag_dicts,
            readiness=readiness_dict,
        )

    @staticmethod
    def run_simulation(wc: WorkingCopy, params: RunSimulationInput) -> RunSimulationOutput:
        doc = wc.circuit_doc
        mode_override = None
        if params.mode:
            mode_override = AnalysisConfig(mode=params.mode)

        try:
            sim_mode, result_dict, ver_dict = run_simulation(
                circuit=doc,
                analysis_override=mode_override,
                verify_with_ngspice=params.verify_with_ngspice,
            )
            wc.last_simulation_result = {
                "mode": sim_mode.value,
                "result": result_dict,
                "verification": ver_dict,
            }

            node_voltages = result_dict.get("node_voltages")
            branch_currents = result_dict.get("branch_currents")

            summary_text = f"Simulation ({sim_mode.value.upper()}) completed successfully."
            if node_voltages:
                summary_text += f" Node voltages: {', '.join(f'{k}={v:.4g}V' for k, v in list(node_voltages.items())[:5])}"

            return RunSimulationOutput(
                status="completed",
                mode=sim_mode.value,
                operating_points=node_voltages,
                node_voltages=node_voltages,
                branch_currents=branch_currents,
                summary=summary_text,
            )
        except Exception as exc:
            return RunSimulationOutput(
                status="failed",
                mode=doc.analysis.mode.value,
                summary=f"Simulation failed: {exc}",
                error=str(exc),
            )

    @staticmethod
    def inspect_simulation_results(wc: WorkingCopy, params: InspectSimulationResultsInput) -> InspectSimulationResultsOutput:
        res = wc.last_simulation_result
        if not res or not res.get("result"):
            raise ValueError("No simulation result available. Call run_simulation first.")

        data = res["result"]
        q = params.quantity
        val: float | None = None
        unit: str = ""

        if q == "node_voltage":
            voltages = data.get("node_voltages", {})
            val = voltages.get(params.target_id)
            unit = "volts"
        elif q == "branch_current":
            currents = data.get("branch_currents", {})
            val = currents.get(params.target_id)
            unit = "amperes"
        elif q == "time_sample":
            traces = data.get("traces", {})
            trace = traces.get(params.target_id, [])
            idx = params.sample_index or 0
            if 0 <= idx < len(trace):
                val = trace[idx]
            unit = "value"

        return InspectSimulationResultsOutput(
            target_id=params.target_id,
            quantity=q,
            value=val,
            unit=unit,
        )

    @staticmethod
    def evaluate_design_objective(wc: WorkingCopy, params: EvaluateDesignObjectiveInput) -> EvaluateDesignObjectiveOutput:
        res = wc.last_simulation_result
        if not res or not res.get("result"):
            raise ValueError("No simulation result available. Call run_simulation first.")

        data = res["result"]
        actual: float | None = None
        if params.objective_type == "target_voltage":
            voltages = data.get("node_voltages", {})
            actual = voltages.get(params.target_id)
        elif params.objective_type == "target_current":
            currents = data.get("branch_currents", {})
            actual = currents.get(params.target_id)

        if actual is None:
            return EvaluateDesignObjectiveOutput(
                satisfied=False,
                objective_type=params.objective_type,
                target_id=params.target_id,
                actual_value=None,
                target_value=params.target_value,
                error_pct=None,
                message=f"Target quantity '{params.target_id}' was not found in simulation results.",
            )

        err_pct: float
        if params.objective_type in ("target_current", "target_voltage"):
            err_signed = abs((actual - params.target_value) / params.target_value) * 100.0 if abs(params.target_value) > 1e-12 else abs(actual - params.target_value) * 100.0
            err_mag = abs((abs(actual) - abs(params.target_value)) / abs(params.target_value)) * 100.0 if abs(params.target_value) > 1e-12 else abs(abs(actual) - abs(params.target_value)) * 100.0
            err_pct = min(err_signed, err_mag)
        elif abs(params.target_value) > 1e-12:
            err_pct = abs((actual - params.target_value) / params.target_value) * 100.0
        else:
            err_pct = abs(actual - params.target_value) * 100.0

        satisfied = err_pct <= params.tolerance_pct
        msg = (
            f"Objective satisfied: actual={actual:.4g}, target={params.target_value:.4g} "
            f"(error={err_pct:.2f}% <= {params.tolerance_pct}%)."
            if satisfied
            else f"Objective unmet: actual={actual:.4g}, target={params.target_value:.4g} "
                 f"(error={err_pct:.2f}% > {params.tolerance_pct}%)."
        )

        return EvaluateDesignObjectiveOutput(
            satisfied=satisfied,
            objective_type=params.objective_type,
            target_id=params.target_id,
            actual_value=actual,
            target_value=params.target_value,
            error_pct=round(err_pct, 2),
            message=msg,
        )


# Mapping of tool name to schema and handler
TOOL_DEFINITIONS = {
    "add_component": (AddComponentInput, ToolRegistry.add_component),
    "modify_component": (ModifyComponentInput, ToolRegistry.modify_component),
    "remove_component": (RemoveComponentInput, ToolRegistry.remove_component),
    "rotate_component": (RotateComponentInput, ToolRegistry.rotate_component),
    "connect_terminals": (ConnectTerminalsInput, ToolRegistry.connect_terminals),
    "add_junction": (AddJunctionInput, ToolRegistry.add_junction),
    "connect_to_junction": (ConnectToJunctionInput, ToolRegistry.connect_to_junction),
    "remove_wire": (RemoveWireInput, ToolRegistry.remove_wire),
    "clear_circuit": (ClearCircuitInput, ToolRegistry.clear_circuit),
    "update_analysis_settings": (UpdateAnalysisSettingsInput, ToolRegistry.update_analysis_settings),
    "create_snapshot": (CreateSnapshotInput, ToolRegistry.create_snapshot),
    "restore_snapshot": (RestoreSnapshotInput, ToolRegistry.restore_snapshot),
    "calculate_component_value": (CalculateComponentValueInput, ToolRegistry.calculate_component_value),
    "get_circuit_topology": (GetCircuitTopologyInput, ToolRegistry.get_circuit_topology),
    "get_component_details": (GetComponentDetailsInput, ToolRegistry.get_component_details),
    "get_node_connections": (GetNodeConnectionsInput, ToolRegistry.get_node_connections),
    "list_components": (ListComponentsInput, ToolRegistry.list_components),
    "find_subcircuits": (FindSubcircuitsInput, ToolRegistry.find_subcircuits),
    "validate_circuit": (ValidateCircuitInput, ToolRegistry.validate_circuit),
    "run_simulation": (RunSimulationInput, ToolRegistry.run_simulation),
    "inspect_simulation_results": (InspectSimulationResultsInput, ToolRegistry.inspect_simulation_results),
    "evaluate_design_objective": (EvaluateDesignObjectiveInput, ToolRegistry.evaluate_design_objective),
}


def execute_tool(tool_name: str, working_copy: WorkingCopy, raw_args: Dict[str, Any]) -> BaseModel:
    """Validate arguments and execute the named tool against the working copy."""
    if tool_name not in TOOL_DEFINITIONS:
        raise ValueError(f"Unknown tool: '{tool_name}'")
    input_model, handler = TOOL_DEFINITIONS[tool_name]
    parsed_input = input_model.model_validate(raw_args or {})
    return handler(working_copy, parsed_input)

