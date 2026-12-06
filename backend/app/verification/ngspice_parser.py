"""Deterministic parser for ngspice wrdata output files."""

from collections.abc import Mapping
from dataclasses import dataclass
import math
from types import MappingProxyType

from app.verification.ngspice_exporter import NgspiceNetlistBundle


class NgspiceParseError(ValueError):
    """Raised when ngspice wrdata output is missing, incomplete, or malformed."""


@dataclass(frozen=True)
class NgspiceDCResult:
    """Parsed DC operating-point results from ngspice."""

    node_voltages: Mapping[int, float]
    component_currents: Mapping[str, float]


@dataclass(frozen=True)
class NgspiceACResult:
    """Parsed AC steady-state phasor results from ngspice."""

    frequency_hz: float
    node_voltages: Mapping[int, complex]
    component_currents: Mapping[str, complex]


@dataclass(frozen=True)
class NgspiceTransientResult:
    """Parsed transient waveform results from ngspice."""

    time_points: tuple[float, ...]
    node_voltages: Mapping[int, tuple[float, ...]]
    component_currents: Mapping[str, tuple[float, ...]]


def _parse_rows(output_text: str, expected_cols: int) -> list[list[float]]:
    lines = [ln.strip() for ln in output_text.splitlines() if ln.strip()]
    if len(lines) < 2:
        raise NgspiceParseError("ngspice output is empty or missing data rows.")
    rows: list[list[float]] = []
    for ln in lines[1:]:
        parts = ln.split()
        if len(parts) != expected_cols:
            raise NgspiceParseError(
                f"Expected {expected_cols} columns in wrdata row, got {len(parts)}."
            )
        try:
            vals = [float(p) for p in parts]
        except ValueError as exc:
            raise NgspiceParseError("Non-numeric value in ngspice wrdata output.") from exc
        if not all(math.isfinite(v) for v in vals):
            raise NgspiceParseError("Non-finite value in ngspice wrdata output.")
        rows.append(vals)
    return rows


def parse_dc_output(output_text: str, bundle: NgspiceNetlistBundle) -> NgspiceDCResult:
    """Parse DC wrdata (2 columns per vector: scale, value)."""
    rows = _parse_rows(output_text, expected_cols=2 * len(bundle.vector_names))
    row = rows[0]

    voltages: dict[int, float] = {0: 0.0}
    currents: dict[str, float] = {}

    for idx, vec in enumerate(bundle.vector_names):
        val = row[2 * idx + 1]
        if vec.startswith("v(") and vec.endswith(")"):
            nid = int(vec[2:-1])
            voltages[nid] = val
        elif vec.startswith("i(") and vec.endswith(")"):
            vname = vec[2:-1].lower()
            comp_id = bundle.voltage_source_map[vname]
            currents[comp_id] = val
        elif vec in bundle.device_current_map:
            comp_id = bundle.device_current_map[vec]
            currents[comp_id] = val

    return NgspiceDCResult(
        node_voltages=MappingProxyType(voltages),
        component_currents=MappingProxyType(currents),
    )


def parse_ac_output(output_text: str, bundle: NgspiceNetlistBundle) -> NgspiceACResult:
    """Parse AC wrdata (3 columns per vector: freq, real, imag)."""
    rows = _parse_rows(output_text, expected_cols=3 * len(bundle.vector_names))
    row = rows[0]
    freq_hz = row[0]

    voltages: dict[int, complex] = {0: 0j}
    currents: dict[str, complex] = {}

    for idx, vec in enumerate(bundle.vector_names):
        cval = complex(row[3 * idx + 1], row[3 * idx + 2])
        if vec.startswith("v(") and vec.endswith(")"):
            nid = int(vec[2:-1])
            voltages[nid] = cval
        elif vec.startswith("i(") and vec.endswith(")"):
            vname = vec[2:-1].lower()
            comp_id = bundle.voltage_source_map[vname]
            currents[comp_id] = cval

    return NgspiceACResult(
        frequency_hz=freq_hz,
        node_voltages=MappingProxyType(voltages),
        component_currents=MappingProxyType(currents),
    )


def parse_transient_output(
    output_text: str,
    bundle: NgspiceNetlistBundle,
) -> NgspiceTransientResult:
    """Parse transient wrdata (2 columns per vector: time, value)."""
    rows = _parse_rows(output_text, expected_cols=2 * len(bundle.vector_names))
    times = tuple(r[0] for r in rows)

    voltages: dict[int, list[float]] = {0: [0.0] * len(rows)}
    currents: dict[str, list[float]] = {}

    for idx, vec in enumerate(bundle.vector_names):
        series = [r[2 * idx + 1] for r in rows]
        if vec.startswith("v(") and vec.endswith(")"):
            nid = int(vec[2:-1])
            voltages[nid] = series
        elif vec.startswith("i(") and vec.endswith(")"):
            vname = vec[2:-1].lower()
            comp_id = bundle.voltage_source_map[vname]
            currents[comp_id] = series
        elif vec in bundle.device_current_map:
            comp_id = bundle.device_current_map[vec]
            currents[comp_id] = series

    return NgspiceTransientResult(
        time_points=times,
        node_voltages=MappingProxyType({k: tuple(v) for k, v in voltages.items()}),
        component_currents=MappingProxyType({k: tuple(v) for k, v in currents.items()}),
    )
