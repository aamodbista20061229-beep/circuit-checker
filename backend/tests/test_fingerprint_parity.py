"""
Cross-language Circuit Fingerprinting Parity Tests (Task 16 Phase 3).

Verifies:
1. Exact parity against shared golden fixtures:
   - fixture_dc_divider.json
   - fixture_switched_rlc.json
2. Canonical JSON string matches expected_canonical_json exactly.
3. SHA-256 hex digest matches expected_sha256 exactly.
4. Layout independence: visual properties (position, rotation, labels, designator) do not alter fingerprint.
5. Wire direction independence: bidirectional endpoint normalization ensures identical fingerprint regardless of endpoint ordering.
6. Electrical sensitivity: electrical parameter or connection changes produce different fingerprints.
"""

import json
from pathlib import Path
import pytest

from app.core.jcs import canonicalize_jcs
from app.services.circuit_fingerprint import (
    compute_canonical_circuit_json,
    compute_circuit_fingerprint,
    extract_normalized_payload,
)

FIXTURES_DIR = Path(__file__).parent / "fixtures" / "circuit_fingerprints"


def _load_fixture(filename: str) -> dict:
    fixture_path = FIXTURES_DIR / filename
    if not fixture_path.exists():
        # Fallback to root tests directory
        root_fixture_path = Path(__file__).parents[2] / "tests" / "fixtures" / "circuit_fingerprints" / filename
        if root_fixture_path.exists():
            fixture_path = root_fixture_path
    with open(fixture_path, "r", encoding="utf-8") as f:
        return json.load(f)


def test_fixture_dc_divider_parity():
    fixture = _load_fixture("fixture_dc_divider.json")
    input_circuit = fixture["input_circuit"]
    expected_normalized = fixture["expected_normalized_payload"]
    expected_canonical = fixture["expected_canonical_json"]
    expected_sha256 = fixture["expected_sha256"]

    normalized = extract_normalized_payload(input_circuit)
    assert normalized == expected_normalized

    canonical_json = compute_canonical_circuit_json(input_circuit)
    assert canonical_json == expected_canonical

    fingerprint = compute_circuit_fingerprint(input_circuit)
    assert fingerprint == expected_sha256


def test_fixture_switched_rlc_parity():
    fixture = _load_fixture("fixture_switched_rlc.json")
    input_circuit = fixture["input_circuit"]
    expected_normalized = fixture["expected_normalized_payload"]
    expected_canonical = fixture["expected_canonical_json"]
    expected_sha256 = fixture["expected_sha256"]

    normalized = extract_normalized_payload(input_circuit)
    assert normalized == expected_normalized

    canonical_json = compute_canonical_circuit_json(input_circuit)
    assert canonical_json == expected_canonical

    fingerprint = compute_circuit_fingerprint(input_circuit)
    assert fingerprint == expected_sha256


def test_layout_independence():
    fixture = _load_fixture("fixture_dc_divider.json")
    circuit1 = json.loads(json.dumps(fixture["input_circuit"]))
    circuit2 = json.loads(json.dumps(fixture["input_circuit"]))

    # Modify visual positions, rotation, labels, and designator in circuit2
    for comp in circuit2["components"]:
        if "visual" in comp:
            comp["visual"]["position"] = {"x": 9999.0, "y": -8888.0}
            comp["visual"]["rotation"] = 180.0
            comp["visual"]["label_visible"] = False
        comp["designator"] = "MODIFIED_" + comp.get("designator", "")

    fp1 = compute_circuit_fingerprint(circuit1)
    fp2 = compute_circuit_fingerprint(circuit2)
    assert fp1 == fp2, "Layout and designator changes must not alter electrical fingerprint"


def test_bidirectional_connection_endpoint_independence():
    fixture = _load_fixture("fixture_dc_divider.json")
    circuit1 = json.loads(json.dumps(fixture["input_circuit"]))
    circuit2 = json.loads(json.dumps(fixture["input_circuit"]))

    # Reverse endpoints in every connection pair of circuit2
    reversed_connections = []
    for conn in circuit2["connections"]:
        if isinstance(conn, list):
            reversed_connections.append([conn[1], conn[0]])
        elif isinstance(conn, dict):
            rev = dict(conn)
            rev["source"], rev["target"] = conn["target"], conn["source"]
            reversed_connections.append(rev)
        else:
            reversed_connections.append(conn)
    circuit2["connections"] = reversed_connections

    canonical1 = compute_canonical_circuit_json(circuit1)
    canonical2 = compute_canonical_circuit_json(circuit2)
    assert canonical1 == canonical2

    fp1 = compute_circuit_fingerprint(circuit1)
    fp2 = compute_circuit_fingerprint(circuit2)
    assert fp1 == fp2, "Reversed wire connection endpoints must produce identical fingerprint"


def test_electrical_parameter_sensitivity():
    fixture = _load_fixture("fixture_dc_divider.json")
    circuit = json.loads(json.dumps(fixture["input_circuit"]))
    base_fp = compute_circuit_fingerprint(circuit)

    # Change R1 resistance
    for comp in circuit["components"]:
        if comp["id"] == "r1":
            comp["parameters"]["resistance"] = 4700

    modified_fp = compute_circuit_fingerprint(circuit)
    assert modified_fp != base_fp, "Changing resistance must produce a different fingerprint"


def test_switch_event_order_preservation():
    """Switch events in analysis/components represent a temporal sequence; order must be preserved."""
    fixture = _load_fixture("fixture_switched_rlc.json")
    circuit1 = json.loads(json.dumps(fixture["input_circuit"]))
    for comp in circuit1["components"]:
        if comp["type"] == "switch" and "events" in comp.get("parameters", {}):
            comp["parameters"]["events"] = [
                {"time_s": 0.001, "target_state": "closed"},
                {"time_s": 0.003, "target_state": "open"},
            ]
    circuit2 = json.loads(json.dumps(circuit1))

    # Reverse events array on switch SW1
    for comp in circuit2["components"]:
        if comp["type"] == "switch" and "events" in comp.get("parameters", {}):
            comp["parameters"]["events"] = list(reversed(comp["parameters"]["events"]))

    canonical1 = compute_canonical_circuit_json(circuit1)
    canonical2 = compute_canonical_circuit_json(circuit2)
    assert canonical1 != canonical2, "Reversing switch events must produce distinct canonical JSON"

    fp1 = compute_circuit_fingerprint(circuit1)
    fp2 = compute_circuit_fingerprint(circuit2)
    assert fp1 != fp2, "Reversing switch events must produce distinct SHA-256 fingerprint"


def test_non_finite_number_rejection():
    """RFC 8785 Section 3.2.2 strictly forbids NaN and Infinity."""
    with pytest.raises(ValueError, match="Non-finite number cannot be serialized in JCS"):
        canonicalize_jcs(float("nan"))

    with pytest.raises(ValueError, match="Non-finite number cannot be serialized in JCS"):
        canonicalize_jcs(float("inf"))

    with pytest.raises(ValueError, match="Non-finite number cannot be serialized in JCS"):
        canonicalize_jcs(float("-inf"))

    # Test within circuit structure
    fixture = _load_fixture("fixture_dc_divider.json")
    bad_circuit = json.loads(json.dumps(fixture["input_circuit"]))
    for comp in bad_circuit["components"]:
        if comp["id"] == "r1":
            comp["parameters"]["resistance"] = float("nan")

    with pytest.raises(ValueError, match="Non-finite number cannot be serialized in JCS"):
        compute_canonical_circuit_json(bad_circuit)


def test_numeric_serialization_boundaries():
    """ECMA-262 / RFC 8785 numeric serialization boundaries:
    - 1e20: 21 digits in fixed decimal -> '100000000000000000000'
    - 1e21: exponential notation -> '1e+21'
    - 1e-6: fixed decimal -> '0.000001'
    - 1e-7: exponential notation -> '1e-7'
    - -0.0: normalized to zero -> '0'
    """
    assert canonicalize_jcs(1e20) == "100000000000000000000"
    assert canonicalize_jcs(1e21) == "1e+21"
    assert canonicalize_jcs(1e-6) == "0.000001"
    assert canonicalize_jcs(1e-7) == "1e-7"
    assert canonicalize_jcs(-0.0) == "0"

    # Negative counterparts
    assert canonicalize_jcs(-1e20) == "-100000000000000000000"
    assert canonicalize_jcs(-1e21) == "-1e+21"
    assert canonicalize_jcs(-1e-6) == "-0.000001"
    assert canonicalize_jcs(-1e-7) == "-1e-7"

