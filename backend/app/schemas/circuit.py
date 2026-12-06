"""Versioned circuit document, connection, junction, and analysis config schemas."""

from enum import Enum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.components import (
    Component,
    NonEmptyStr,
    Position,
    PositiveFiniteFloat,
)


class AnalysisMode(str, Enum):
    """Supported V1 simulation analysis modes."""

    DC = "dc"
    AC = "ac"
    TRANSIENT = "transient"


class TerminalEndpointRef(BaseModel):
    """Reference to a specific terminal on a component."""

    model_config = ConfigDict(extra="forbid")

    kind: Literal["terminal"] = "terminal"
    component_id: NonEmptyStr
    terminal_id: NonEmptyStr


class JunctionEndpointRef(BaseModel):
    """Reference to an explicit electrical junction."""

    model_config = ConfigDict(extra="forbid")

    kind: Literal["junction"] = "junction"
    junction_id: NonEmptyStr


EndpointRef = Annotated[
    TerminalEndpointRef | JunctionEndpointRef,
    Field(discriminator="kind"),
]


class WireConnection(BaseModel):
    """Explicit electrical connection between two endpoints; waypoints are visual only."""

    model_config = ConfigDict(extra="forbid")

    id: NonEmptyStr
    source: EndpointRef
    target: EndpointRef
    waypoints: list[Position] = Field(default_factory=list)


class Junction(BaseModel):
    """Intentional electrical joining point."""

    model_config = ConfigDict(extra="forbid")

    id: NonEmptyStr
    position: Position | None = None


class AnalysisConfig(BaseModel):
    """Schema-level analysis configuration for DC, AC, and Transient modes."""

    model_config = ConfigDict(extra="forbid")

    mode: AnalysisMode = AnalysisMode.DC
    ac_frequency_hz: PositiveFiniteFloat | None = None
    t_stop_s: PositiveFiniteFloat | None = None
    t_step_s: PositiveFiniteFloat | None = None

    @model_validator(mode="after")
    def _validate_mode_requirements(self) -> "AnalysisConfig":
        if self.mode == AnalysisMode.AC and self.ac_frequency_hz is None:
            raise ValueError("AC analysis mode requires a positive 'ac_frequency_hz'.")
        if self.mode == AnalysisMode.TRANSIENT:
            if self.t_stop_s is None or self.t_step_s is None:
                raise ValueError(
                    "Transient analysis mode requires positive 't_stop_s' and 't_step_s'."
                )
            if self.t_step_s > self.t_stop_s:
                raise ValueError("'t_step_s' must be less than or equal to 't_stop_s'.")
        return self


class CircuitMetadata(BaseModel):
    """Descriptive metadata for a circuit document."""

    model_config = ConfigDict(extra="forbid")

    name: NonEmptyStr
    description: str | None = None


class CircuitDocument(BaseModel):
    """Versioned canonical circuit document schema."""

    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.0"] = "1.0"
    circuit_id: NonEmptyStr
    metadata: CircuitMetadata
    components: list[Component]
    connections: list[WireConnection] = Field(default_factory=list)
    junctions: list[Junction] = Field(default_factory=list)
    analysis: AnalysisConfig = Field(default_factory=AnalysisConfig)

    @model_validator(mode="after")
    def _validate_uniqueness_and_references(self) -> "CircuitDocument":
        component_terminals: dict[str, set[str]] = {}
        designators: set[str] = set()
        for comp in self.components:
            if comp.id in component_terminals:
                raise ValueError(f"Duplicate component id '{comp.id}'.")
            if comp.designator in designators:
                raise ValueError(f"Duplicate component designator '{comp.designator}'.")
            designators.add(comp.designator)
            component_terminals[comp.id] = {t.id for t in comp.terminals}

        junction_ids: set[str] = set()
        for junc in self.junctions:
            if junc.id in junction_ids:
                raise ValueError(f"Duplicate junction id '{junc.id}'.")
            junction_ids.add(junc.id)

        connection_ids: set[str] = set()
        for conn in self.connections:
            if conn.id in connection_ids:
                raise ValueError(f"Duplicate connection id '{conn.id}'.")
            connection_ids.add(conn.id)
            for endpoint in (conn.source, conn.target):
                if isinstance(endpoint, TerminalEndpointRef):
                    terms = component_terminals.get(endpoint.component_id)
                    if terms is None or endpoint.terminal_id not in terms:
                        raise ValueError(
                            f"Connection '{conn.id}' references unknown terminal "
                            f"'{endpoint.component_id}.{endpoint.terminal_id}'."
                        )
                elif endpoint.junction_id not in junction_ids:
                    raise ValueError(
                        f"Connection '{conn.id}' references unknown junction "
                        f"'{endpoint.junction_id}'."
                    )

        return self
