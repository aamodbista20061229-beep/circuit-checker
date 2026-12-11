"""V1 electrical component, terminal, parameter, and visual metadata schemas."""

from enum import Enum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

FiniteFloat = Annotated[float, Field(allow_inf_nan=False)]
PositiveFiniteFloat = Annotated[float, Field(gt=0.0, allow_inf_nan=False)]
NonNegativeFiniteFloat = Annotated[float, Field(ge=0.0, allow_inf_nan=False)]
NonEmptyStr = Annotated[str, Field(min_length=1)]


class ComponentType(str, Enum):
    """Supported V1 circuit component types."""

    RESISTOR = "resistor"
    CAPACITOR = "capacitor"
    INDUCTOR = "inductor"
    DC_VOLTAGE_SOURCE = "dc_voltage_source"
    AC_VOLTAGE_SOURCE = "ac_voltage_source"
    DC_CURRENT_SOURCE = "dc_current_source"
    AC_CURRENT_SOURCE = "ac_current_source"
    SWITCH = "switch"
    GROUND = "ground"


class Terminal(BaseModel):
    """Explicit electrical terminal belonging to a component."""

    model_config = ConfigDict(extra="forbid")

    id: NonEmptyStr
    name: NonEmptyStr
    order: int = Field(ge=0)


class Position(BaseModel):
    """Visual 2D canvas coordinates (never used for electrical connectivity)."""

    model_config = ConfigDict(extra="forbid")

    x: FiniteFloat
    y: FiniteFloat


class VisualMetadata(BaseModel):
    """Optional visual/editor properties for a component."""

    model_config = ConfigDict(extra="forbid")

    position: Position
    rotation: FiniteFloat = 0.0
    label_visible: bool = True


class ResistorParams(BaseModel):
    """Ideal resistor parameters in SI units (ohms)."""

    model_config = ConfigDict(extra="forbid")

    resistance: PositiveFiniteFloat


class CapacitorParams(BaseModel):
    """Ideal capacitor parameters in SI units (farads, volts)."""

    model_config = ConfigDict(extra="forbid")

    capacitance: PositiveFiniteFloat
    initial_voltage: FiniteFloat = 0.0


class InductorParams(BaseModel):
    """Ideal inductor parameters in SI units (henries, amperes)."""

    model_config = ConfigDict(extra="forbid")

    inductance: PositiveFiniteFloat
    initial_current: FiniteFloat = 0.0


class DCVoltageSourceParams(BaseModel):
    """Ideal DC voltage source parameters in SI units (volts)."""

    model_config = ConfigDict(extra="forbid")

    voltage: FiniteFloat


class DCCurrentSourceParams(BaseModel):
    """Ideal DC current source parameters in SI units (amperes)."""

    model_config = ConfigDict(extra="forbid")

    current: FiniteFloat


class ACVoltageSourceParams(BaseModel):
    """Sinusoidal AC voltage source parameters in SI units."""

    model_config = ConfigDict(extra="forbid")

    amplitude: NonNegativeFiniteFloat
    frequency: PositiveFiniteFloat
    phase_deg: FiniteFloat = 0.0
    dc_offset: FiniteFloat = 0.0


class ACCurrentSourceParams(BaseModel):
    """Sinusoidal AC current source parameters in SI units."""

    model_config = ConfigDict(extra="forbid")

    amplitude: NonNegativeFiniteFloat
    frequency: PositiveFiniteFloat
    phase_deg: FiniteFloat = 0.0
    dc_offset: FiniteFloat = 0.0


class GroundParams(BaseModel):
    """Ground reference node parameters (empty)."""

    model_config = ConfigDict(extra="forbid")


class SwitchEvent(BaseModel):
    """Timed state transition event for an SPST switch."""

    model_config = ConfigDict(extra="forbid")

    time_s: PositiveFiniteFloat
    target_state: Literal["open", "closed"]


class SwitchParams(BaseModel):
    """SPST switch parameters including initial state and scheduled transition events."""

    model_config = ConfigDict(extra="forbid")

    initial_state: Literal["open", "closed"] = "open"
    events: list[SwitchEvent] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_events(self) -> "SwitchParams":
        if not self.events:
            return self

        # Check positive finite, unique times, and chronological order
        prev_time = 0.0
        seen_times: set[float] = set()
        for i, ev in enumerate(self.events):
            t = ev.time_s
            if t in seen_times:
                raise ValueError(f"Duplicate switch event time {t}s at index {i}.")
            seen_times.add(t)
            if t < prev_time:
                raise ValueError(
                    f"Switch events must be chronologically ordered. Event at index {i} ({t}s) occurs before previous ({prev_time}s)."
                )
            prev_time = t
        return self


class _ComponentBase(BaseModel):
    """Shared structural fields and terminal-uniqueness checks for components."""

    model_config = ConfigDict(extra="forbid")

    id: NonEmptyStr
    designator: NonEmptyStr
    terminals: list[Terminal]
    visual: VisualMetadata | None = None

    @model_validator(mode="after")
    def _validate_unique_terminal_ids(self) -> "_ComponentBase":
        seen: set[str] = set()
        for terminal in self.terminals:
            if terminal.id in seen:
                raise ValueError(
                    f"Duplicate terminal id '{terminal.id}' in component '{self.id}'."
                )
            seen.add(terminal.id)
        return self


class _TwoTerminalComponentBase(_ComponentBase):
    """Base for all two-terminal V1 components."""

    terminals: list[Terminal] = Field(min_length=2, max_length=2)


class ResistorComponent(_TwoTerminalComponentBase):
    type: Literal[ComponentType.RESISTOR] = ComponentType.RESISTOR
    parameters: ResistorParams


class CapacitorComponent(_TwoTerminalComponentBase):
    type: Literal[ComponentType.CAPACITOR] = ComponentType.CAPACITOR
    parameters: CapacitorParams


class InductorComponent(_TwoTerminalComponentBase):
    type: Literal[ComponentType.INDUCTOR] = ComponentType.INDUCTOR
    parameters: InductorParams


class DCVoltageSourceComponent(_TwoTerminalComponentBase):
    type: Literal[ComponentType.DC_VOLTAGE_SOURCE] = ComponentType.DC_VOLTAGE_SOURCE
    parameters: DCVoltageSourceParams


class ACVoltageSourceComponent(_TwoTerminalComponentBase):
    type: Literal[ComponentType.AC_VOLTAGE_SOURCE] = ComponentType.AC_VOLTAGE_SOURCE
    parameters: ACVoltageSourceParams


class DCCurrentSourceComponent(_TwoTerminalComponentBase):
    type: Literal[ComponentType.DC_CURRENT_SOURCE] = ComponentType.DC_CURRENT_SOURCE
    parameters: DCCurrentSourceParams


class ACCurrentSourceComponent(_TwoTerminalComponentBase):
    type: Literal[ComponentType.AC_CURRENT_SOURCE] = ComponentType.AC_CURRENT_SOURCE
    parameters: ACCurrentSourceParams


class GroundComponent(_ComponentBase):
    type: Literal[ComponentType.GROUND] = ComponentType.GROUND
    parameters: GroundParams = Field(default_factory=GroundParams)
    terminals: list[Terminal] = Field(min_length=1, max_length=1)


class SwitchComponent(_TwoTerminalComponentBase):
    type: Literal[ComponentType.SWITCH] = ComponentType.SWITCH
    parameters: SwitchParams = Field(default_factory=SwitchParams)


Component = Annotated[
    ResistorComponent
    | CapacitorComponent
    | InductorComponent
    | DCVoltageSourceComponent
    | ACVoltageSourceComponent
    | DCCurrentSourceComponent
    | ACCurrentSourceComponent
    | SwitchComponent
    | GroundComponent,
    Field(discriminator="type"),
]
