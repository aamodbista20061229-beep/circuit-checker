"""Pydantic schemas for agent tools, tasks, events, and change sets."""

from enum import Enum
from typing import Annotated, Any, Literal
from pydantic import AliasChoices, BaseModel, ConfigDict, Field

from app.schemas.circuit import AnalysisMode, EndpointRef, TerminalEndpointRef, JunctionEndpointRef
from app.schemas.components import ComponentType, Position, VisualMetadata


# ==========================================
# Tool Input & Output Schemas (22 Tools)
# ==========================================

# 1. add_component
class AddComponentInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    type: ComponentType = Field(validation_alias=AliasChoices("type", "component_type"))
    name: str = Field(default="C1", validation_alias=AliasChoices("name", "designator"), description="Designator prefix or label, e.g. 'R1', 'C_filt'")
    x: float = Field(default=0.0, description="X coordinate on canvas (typically 20px grid increments)")
    y: float = Field(default=0.0, description="Y coordinate on canvas (typically 20px grid increments)")
    rotation: Literal[0, 90, 180, 270] = Field(default=0, description="Rotation in degrees")
    parameters: dict[str, Any] = Field(
        default_factory=dict,
        validation_alias=AliasChoices("parameters", "properties"),
        description="Component parameters, e.g. {'resistance': 1000} or {'voltage': 5.0}"
    )

class AddComponentOutput(BaseModel):
    component_id: str
    designator: str
    type: ComponentType
    terminals: list[str]
    position: dict[str, float]

    @property
    def id(self) -> str:
        return self.component_id


# 2. modify_component
class ModifyComponentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    component_id: str = Field(description="ID of component to modify")
    parameters: dict[str, Any] = Field(description="New parameter dictionary to apply")

class ModifyComponentOutput(BaseModel):
    component_id: str
    parameters: dict[str, Any]


# 3. remove_component
class RemoveComponentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    component_id: str = Field(description="ID of component to delete")

class RemoveComponentOutput(BaseModel):
    removed_component_id: str
    removed_connection_ids: list[str]


# 4. rotate_component
class RotateComponentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    component_id: str = Field(description="ID of component to rotate")
    rotation_deg: Literal[0, 90, 180, 270] = Field(description="Target rotation angle")

class RotateComponentOutput(BaseModel):
    component_id: str
    rotation_deg: int


# 5. connect_terminals
class ConnectTerminalsInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    source_component_id: str = Field(validation_alias=AliasChoices("source_component_id", "from_component_id"), description="ID of source component")
    source_terminal_id: str = Field(validation_alias=AliasChoices("source_terminal_id", "from_terminal_id"), description="Terminal ID on source component, e.g. 't1' or 't2'")
    target_component_id: str = Field(validation_alias=AliasChoices("target_component_id", "to_component_id"), description="ID of target component")
    target_terminal_id: str = Field(validation_alias=AliasChoices("target_terminal_id", "to_terminal_id"), description="Terminal ID on target component, e.g. 't1' or 't2'")

class ConnectTerminalsOutput(BaseModel):
    connection_id: str
    source: str
    target: str


# 6. add_junction
class AddJunctionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    x: float = Field(description="X coordinate on canvas")
    y: float = Field(description="Y coordinate on canvas")

class AddJunctionOutput(BaseModel):
    junction_id: str
    position: dict[str, float]


# 7. connect_to_junction
class ConnectToJunctionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    endpoint_component_id: str | None = Field(default=None, description="Component ID if connecting from a terminal")
    endpoint_terminal_id: str | None = Field(default=None, description="Terminal ID if connecting from a terminal")
    endpoint_junction_id: str | None = Field(default=None, description="Junction ID if connecting from another junction")
    target_junction_id: str = Field(description="Target junction ID to connect into")

class ConnectToJunctionOutput(BaseModel):
    connection_id: str
    source: str
    target_junction_id: str


# 8. remove_wire
class RemoveWireInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    connection_id: str = Field(description="ID of the wire connection to remove")

class RemoveWireOutput(BaseModel):
    removed_connection_id: str


# 9. clear_circuit
class ClearCircuitInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: bool = Field(default=True, description="Safety confirmation flag")

class ClearCircuitOutput(BaseModel):
    cleared: bool
    prior_component_count: int


# 10. update_analysis_settings
class UpdateAnalysisSettingsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: AnalysisMode = Field(description="Target analysis mode ('dc', 'ac', or 'transient')")
    ac_frequency_hz: float | None = Field(default=None, description="Frequency in Hz for AC analysis (must be >0)")
    t_stop_s: float | None = Field(default=None, description="Stop time in seconds for Transient analysis")
    t_step_s: float | None = Field(default=None, description="Step time in seconds for Transient analysis")

class UpdateAnalysisSettingsOutput(BaseModel):
    analysis: dict[str, Any]


# 11. create_snapshot
class CreateSnapshotInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    label: str = Field(default="checkpoint", validation_alias=AliasChoices("label", "snapshot_label", "snapshot_id"), description="Descriptive snapshot label, e.g. 'before_ac_filter'")

class CreateSnapshotOutput(BaseModel):
    label: str
    component_count: int

    @property
    def snapshot_id(self) -> str:
        return self.label


# 12. restore_snapshot
class RestoreSnapshotInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    label: str = Field(validation_alias=AliasChoices("label", "snapshot_id"), description="Snapshot label to restore")

class RestoreSnapshotOutput(BaseModel):
    restored: bool
    label: str


# 13. calculate_component_value
class ComponentFormula(str, Enum):
    VOLTAGE_DIVIDER = "voltage_divider"
    RC_CUTOFF = "rc_cutoff"
    RL_CUTOFF = "rl_cutoff"
    RLC_RESONANT_FREQ = "rlc_resonant_freq"
    OHMS_LAW = "ohms_law"

class CalculateComponentValueInput(BaseModel):
    model_config = ConfigDict(extra="ignore")
    formula: ComponentFormula = Field(description="Electrical formula to calculate")
    target: str = Field(default="r2", description="Target parameter to solve for, e.g. 'resistance', 'capacitance', 'r2'")
    knowns: dict[str, float] = Field(
        default_factory=dict,
        validation_alias=AliasChoices("knowns", "inputs"),
        description="Dictionary of known parameter values in SI units"
    )
    series: str | None = Field(default="E24", description="Standard series to select nearest value from")

class CalculateComponentValueOutput(BaseModel):
    target: str
    theoretical_value: float
    standard_e24_value: float
    standard_e96_value: float
    unit: str

    @property
    def exact_value(self) -> float:
        return self.theoretical_value

    @property
    def nearest_standard_value(self) -> float:
        return self.standard_e24_value


# 14. get_circuit_topology
class GetCircuitTopologyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

class GetCircuitTopologyOutput(BaseModel):
    node_count: int
    nodes: list[dict[str, Any]]
    ground_node: str | None
    floating_terminals: list[str]


# 15. get_component_details
class GetComponentDetailsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    component_id: str = Field(description="ID of component to inspect")

class GetComponentDetailsOutput(BaseModel):
    id: str
    designator: str
    type: ComponentType
    parameters: dict[str, Any]
    position: dict[str, float]
    rotation: float
    terminals: list[dict[str, Any]]
    connected_wires: list[str]


# 16. get_node_connections
class GetNodeConnectionsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    node_id: str = Field(description="Canonical electrical node ID, e.g. 'n0', 'n1'")

class GetNodeConnectionsOutput(BaseModel):
    node_id: str
    terminals: list[str]
    junctions: list[str]
    is_ground: bool


# 17. list_components
class ListComponentsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type_filter: ComponentType | None = Field(default=None, description="Optional component type filter")

class ListComponentsOutput(BaseModel):
    total_count: int
    components: list[dict[str, Any]]


# 18. find_subcircuits
class FindSubcircuitsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

class FindSubcircuitsOutput(BaseModel):
    subcircuit_count: int
    subcircuits: list[list[str]]


# 19. validate_circuit
class ValidateCircuitInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

class ValidateCircuitOutput(BaseModel):
    is_valid: bool
    diagnostics: list[dict[str, Any]]
    readiness: dict[str, bool]


# 20. run_simulation
class RunSimulationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: AnalysisMode | None = Field(default=None, description="Analysis mode override")
    verify_with_ngspice: bool = Field(default=False, description="Run secondary ngspice verification")

class RunSimulationOutput(BaseModel):
    status: Literal["completed", "failed"]
    mode: str
    operating_points: dict[str, float] | None = None
    node_voltages: dict[str, float] | None = None
    branch_currents: dict[str, float] | None = None
    summary: str
    error: str | None = None


# 21. inspect_simulation_results
class InspectSimulationResultsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    quantity: Literal["node_voltage", "branch_current", "time_sample"] = Field(
        description="Physical quantity to extract"
    )
    target_id: str = Field(description="Node ID (e.g. 'n1') or Component ID (e.g. 'comp-r1')")
    sample_index: int | None = Field(default=None, description="Sample index for transient waveforms")

class InspectSimulationResultsOutput(BaseModel):
    target_id: str
    quantity: str
    value: float | None
    unit: str
    phase_deg: float | None = None


# 22. evaluate_design_objective
class EvaluateDesignObjectiveInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    objective_type: Literal["target_voltage", "target_current", "frequency_cutoff", "attenuation_db"] = Field(
        description="Type of design objective"
    )
    target_id: str = Field(description="Node ID, component ID, or measurement point")
    target_value: float = Field(description="Target numerical value in SI units")
    tolerance_pct: float = Field(default=5.0, description="Acceptable percentage tolerance, e.g. 5.0 for ±5%")

class EvaluateDesignObjectiveOutput(BaseModel):
    satisfied: bool
    objective_type: str
    target_id: str
    actual_value: float | None
    target_value: float
    error_pct: float | None
    message: str


# ==========================================
# Semantic Diff Schemas for Previews
# ==========================================

class DiffAddedComponent(BaseModel):
    id: str
    type: str
    position: dict[str, float]
    rotation: float = 0.0
    properties: dict[str, Any] = Field(default_factory=dict)

class DiffModifiedComponent(BaseModel):
    id: str
    type: str
    before_properties: dict[str, Any] = Field(default_factory=dict)
    after_properties: dict[str, Any] = Field(default_factory=dict)
    before_position: dict[str, float] | None = None
    after_position: dict[str, float] | None = None
    before_rotation: float | None = None
    after_rotation: float | None = None

class DiffRemovedComponent(BaseModel):
    id: str
    type: str

class DiffAddedWire(BaseModel):
    id: str
    start: Any
    end: Any

class DiffRemovedWire(BaseModel):
    id: str

class DiffAddedJunction(BaseModel):
    id: str
    position: dict[str, float]

class DiffRemovedJunction(BaseModel):
    id: str

class AgentDiffModel(BaseModel):
    added_components: list[DiffAddedComponent] = Field(default_factory=list)
    modified_components: list[DiffModifiedComponent] = Field(default_factory=list)
    removed_components: list[DiffRemovedComponent] = Field(default_factory=list)
    added_wires: list[DiffAddedWire] = Field(default_factory=list)
    removed_wires: list[DiffRemovedWire] = Field(default_factory=list)
    added_junctions: list[DiffAddedJunction] = Field(default_factory=list)
    removed_junctions: list[DiffRemovedJunction] = Field(default_factory=list)

