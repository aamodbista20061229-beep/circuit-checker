"""Unit tests for V1 component and circuit Pydantic schemas."""

import math
import pytest
from pydantic import ValidationError

from app.schemas import (
    AnalysisConfig,
    AnalysisMode,
    CircuitDocument,
    ComponentType,
)


def _two_terms(prefix: str) -> list[dict]:
    return [
        {"id": f"{prefix}_1", "name": "1", "order": 0},
        {"id": f"{prefix}_2", "name": "2", "order": 1},
    ]


def test_series_rc_circuit_document_valid() -> None:
    payload = {
        "schema_version": "1.0",
        "circuit_id": "circuit_rc_001",
        "metadata": {"name": "Series RC Circuit"},
        "analysis": {"mode": "transient", "t_stop_s": 0.01, "t_step_s": 0.0001},
        "components": [
            {
                "id": "comp_v1",
                "designator": "V1",
                "type": "dc_voltage_source",
                "parameters": {"voltage": 5.0},
                "terminals": _two_terms("comp_v1"),
                "visual": {"position": {"x": 100.0, "y": 200.0}, "rotation": 0.0},
            },
            {
                "id": "comp_r1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 1000.0},
                "terminals": _two_terms("comp_r1"),
            },
            {
                "id": "comp_c1",
                "designator": "C1",
                "type": "capacitor",
                "parameters": {"capacitance": 1e-6, "initial_voltage": 0.0},
                "terminals": _two_terms("comp_c1"),
            },
            {
                "id": "comp_gnd1",
                "designator": "GND1",
                "type": "ground",
                "parameters": {},
                "terminals": [{"id": "comp_gnd1_gnd", "name": "gnd", "order": 0}],
            },
        ],
        "junctions": [{"id": "junc_0", "position": {"x": 100.0, "y": 280.0}}],
        "connections": [
            {
                "id": "wire_1",
                "source": {"kind": "terminal", "component_id": "comp_v1", "terminal_id": "comp_v1_1"},
                "target": {"kind": "terminal", "component_id": "comp_r1", "terminal_id": "comp_r1_1"},
                "waypoints": [{"x": 150.0, "y": 120.0}],
            },
            {
                "id": "wire_2",
                "source": {"kind": "terminal", "component_id": "comp_r1", "terminal_id": "comp_r1_2"},
                "target": {"kind": "terminal", "component_id": "comp_c1", "terminal_id": "comp_c1_1"},
            },
            {
                "id": "wire_3",
                "source": {"kind": "terminal", "component_id": "comp_c1", "terminal_id": "comp_c1_2"},
                "target": {"kind": "junction", "junction_id": "junc_0"},
            },
            {
                "id": "wire_4",
                "source": {"kind": "terminal", "component_id": "comp_v1", "terminal_id": "comp_v1_2"},
                "target": {"kind": "junction", "junction_id": "junc_0"},
            },
            {
                "id": "wire_5",
                "source": {"kind": "terminal", "component_id": "comp_gnd1", "terminal_id": "comp_gnd1_gnd"},
                "target": {"kind": "junction", "junction_id": "junc_0"},
            },
        ],
    }
    doc = CircuitDocument.model_validate(payload)
    assert doc.schema_version == "1.0"
    assert len(doc.components) == 4
    assert doc.analysis.mode == AnalysisMode.TRANSIENT


def test_all_canonical_component_types_valid() -> None:
    components = [
        {"id": "c1", "designator": "R1", "type": "resistor", "parameters": {"resistance": 100.0}, "terminals": _two_terms("c1")},
        {"id": "c2", "designator": "C1", "type": "capacitor", "parameters": {"capacitance": 1e-6}, "terminals": _two_terms("c2")},
        {"id": "c3", "designator": "L1", "type": "inductor", "parameters": {"inductance": 1e-3}, "terminals": _two_terms("c3")},
        {"id": "c4", "designator": "V1", "type": "dc_voltage_source", "parameters": {"voltage": -12.0}, "terminals": _two_terms("c4")},
        {"id": "c5", "designator": "I1", "type": "dc_current_source", "parameters": {"current": 0.5}, "terminals": _two_terms("c5")},
        {"id": "c6", "designator": "VAC1", "type": "ac_voltage_source", "parameters": {"amplitude": 10.0, "frequency": 60.0, "phase_deg": 45.0, "dc_offset": 1.0}, "terminals": _two_terms("c6")},
        {"id": "c7", "designator": "IAC1", "type": "ac_current_source", "parameters": {"amplitude": 2.0, "frequency": 1000.0}, "terminals": _two_terms("c7")},
        {"id": "c8", "designator": "GND1", "type": "ground", "parameters": {}, "terminals": [{"id": "c8_g", "name": "gnd", "order": 0}]},
        {"id": "c9", "designator": "SW1", "type": "switch", "parameters": {"initial_state": "open"}, "terminals": _two_terms("c9")},
    ]
    doc = CircuitDocument.model_validate({
        "circuit_id": "all_canonical",
        "metadata": {"name": "All Canonical Components"},
        "components": components,
    })
    # Explicitly verifies all 8 canonical V1 components plus authorized SPST switch
    assert {c.type for c in doc.components} == set(ComponentType)
    assert len(doc.components) == 9


def test_rejects_mismatched_parameters_and_out_of_scope_types() -> None:
    with pytest.raises(ValidationError):
        CircuitDocument.model_validate({
            "circuit_id": "bad_1",
            "metadata": {"name": "Mismatched"},
            "components": [{
                "id": "r1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"capacitance": 1e-6},
                "terminals": _two_terms("r1"),
            }],
        })

    with pytest.raises(ValidationError):
        CircuitDocument.model_validate({
            "circuit_id": "bad_2",
            "metadata": {"name": "Out of scope"},
            "components": [{
                "id": "d1",
                "designator": "D1",
                "type": "diode",
                "parameters": {},
                "terminals": _two_terms("d1"),
            }],
        })


@pytest.mark.parametrize("bad_val", [0.0, -10.0, math.nan, math.inf, -math.inf])
def test_rejects_non_positive_or_non_finite_passive_values(bad_val: float) -> None:
    with pytest.raises(ValidationError):
        CircuitDocument.model_validate({
            "circuit_id": "bad_r",
            "metadata": {"name": "Bad R"},
            "components": [{
                "id": "r1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": bad_val},
                "terminals": _two_terms("r1"),
            }],
        })


def test_analysis_config_mode_validation() -> None:
    dc = AnalysisConfig(mode=AnalysisMode.DC)
    assert dc.ac_frequency_hz is None

    ac = AnalysisConfig(mode=AnalysisMode.AC, ac_frequency_hz=60.0)
    assert ac.ac_frequency_hz == 60.0

    with pytest.raises(ValidationError):
        AnalysisConfig(mode=AnalysisMode.AC)

    tr = AnalysisConfig(mode=AnalysisMode.TRANSIENT, t_stop_s=0.1, t_step_s=0.001)
    assert tr.t_stop_s == 0.1

    with pytest.raises(ValidationError):
        AnalysisConfig(mode=AnalysisMode.TRANSIENT, t_stop_s=0.1)

    with pytest.raises(ValidationError):
        AnalysisConfig(mode=AnalysisMode.TRANSIENT, t_stop_s=0.01, t_step_s=0.02)


def test_terminal_uniqueness_and_endpoint_reference_integrity() -> None:
    with pytest.raises(ValidationError):
        CircuitDocument.model_validate({
            "circuit_id": "dup_term",
            "metadata": {"name": "Dup Term"},
            "components": [{
                "id": "r1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 100.0},
                "terminals": [
                    {"id": "same_t", "name": "1", "order": 0},
                    {"id": "same_t", "name": "2", "order": 1},
                ],
            }],
        })

    with pytest.raises(ValidationError):
        CircuitDocument.model_validate({
            "circuit_id": "bad_ref",
            "metadata": {"name": "Bad Ref"},
            "components": [{
                "id": "r1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 100.0},
                "terminals": _two_terms("r1"),
            }],
            "connections": [{
                "id": "w1",
                "source": {"kind": "terminal", "component_id": "r1", "terminal_id": "missing_t"},
                "target": {"kind": "terminal", "component_id": "r1", "terminal_id": "r1_2"},
            }],
        })


def test_visual_changes_do_not_affect_connectivity() -> None:
    base = {
        "circuit_id": "vis_1",
        "metadata": {"name": "Visual Independence"},
        "components": [
            {
                "id": "r1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 100.0},
                "terminals": _two_terms("r1"),
                "visual": {"position": {"x": 10.0, "y": 20.0}, "rotation": 0.0},
            },
            {
                "id": "g1",
                "designator": "GND1",
                "type": "ground",
                "parameters": {},
                "terminals": [{"id": "g1_t", "name": "gnd", "order": 0}],
            },
        ],
        "connections": [{
            "id": "w1",
            "source": {"kind": "terminal", "component_id": "r1", "terminal_id": "r1_1"},
            "target": {"kind": "terminal", "component_id": "g1", "terminal_id": "g1_t"},
            "waypoints": [{"x": 50.0, "y": 50.0}],
        }],
    }
    doc1 = CircuitDocument.model_validate(base)
    base["components"][0]["visual"] = {"position": {"x": 999.0, "y": 888.0}, "rotation": 90.0}
    base["connections"][0]["waypoints"] = [{"x": 123.0, "y": 456.0}]
    doc2 = CircuitDocument.model_validate(base)

    assert doc1.connections[0].source == doc2.connections[0].source
    assert doc1.connections[0].target == doc2.connections[0].target
