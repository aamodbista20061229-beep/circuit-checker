"""
Deterministic Circuit Fingerprinting Service.

Extracts normalized electrical topology from a CircuitDocument and generates
a cross-language deterministic SHA-256 fingerprint using RFC 8785 JCS canonicalization.

Excluded from fingerprint:
- Visual layout: positions (x, y), rotation, label visibility, wire waypoints.
- Designators and human-facing metadata: name, description, terminal names.
- Annotations and UI preferences.

Included in fingerprint:
- Schema version and circuit ID.
- Analysis mode and parameters (ac_frequency_hz, t_stop_s, t_step_s).
- Electrical components (id, type, terminals with order, parameters with normalized defaults).
- Normalized bidirectional connections (endpoints sorted within each pair, pairs sorted).
- Junction IDs (sorted).
"""

from __future__ import annotations

import hashlib
from typing import Any, Dict, List, Tuple

from app.core.jcs import canonicalize_jcs


def _endpoint_ref_to_str(endpoint: Any) -> str:
    """Convert an EndpointRef dict or object to canonical string representation."""
    if isinstance(endpoint, dict):
        kind = endpoint.get("kind")
        if kind == "terminal":
            return f"terminal|{endpoint.get('component_id')}|{endpoint.get('terminal_id')}"
        elif kind == "junction":
            return f"junction|{endpoint.get('junction_id')}"
    elif hasattr(endpoint, "kind"):
        if endpoint.kind == "terminal":
            return f"terminal|{endpoint.component_id}|{endpoint.terminal_id}"
        elif endpoint.kind == "junction":
            return f"junction|{endpoint.junction_id}"
    raise ValueError(f"Invalid endpoint format: {endpoint}")


def _normalize_component_parameters(comp_type: str, raw_params: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize component parameters and populate schema defaults."""
    params: Dict[str, Any] = dict(raw_params) if raw_params else {}
    normalized: Dict[str, Any] = {}

    if comp_type == "resistor":
        if "resistance" in params:
            normalized["resistance"] = params["resistance"]

    elif comp_type == "capacitor":
        if "capacitance" in params:
            normalized["capacitance"] = params["capacitance"]
        normalized["initial_voltage"] = params.get("initial_voltage", 0)

    elif comp_type == "inductor":
        if "inductance" in params:
            normalized["inductance"] = params["inductance"]
        normalized["initial_current"] = params.get("initial_current", 0)

    elif comp_type == "dc_voltage_source":
        if "voltage" in params:
            normalized["voltage"] = params["voltage"]

    elif comp_type == "dc_current_source":
        if "current" in params:
            normalized["current"] = params["current"]

    elif comp_type in ("ac_voltage_source", "ac_current_source"):
        if "amplitude" in params:
            normalized["amplitude"] = params["amplitude"]
        if "frequency_hz" in params:
            normalized["frequency_hz"] = params["frequency_hz"]
        normalized["phase_deg"] = params.get("phase_deg", 0)
        normalized["dc_offset"] = params.get("dc_offset", 0)

    elif comp_type == "switch":
        normalized["initial_state"] = params.get("initial_state", "open")
        raw_events = params.get("events", [])
        events = []
        for event in raw_events:
            if isinstance(event, dict):
                ev = {
                    "target_state": event.get("target_state", "closed"),
                    "time_s": event.get("time_s", 0.0),
                }
            else:
                ev = {
                    "target_state": getattr(event, "target_state", "closed"),
                    "time_s": getattr(event, "time_s", 0.0),
                }
            events.append(ev)
        normalized["events"] = events

    else:
        # Pass through any other parameters sorted
        for k, v in params.items():
            normalized[k] = v

    return normalized


def extract_normalized_payload(circuit: Any) -> Dict[str, Any]:
    """
    Extract deterministic, layout-independent normalized dictionary representing
    the electrical topology and analysis settings of the circuit.
    """
    if isinstance(circuit, dict):
        schema_version = str(circuit.get("schema_version", "1.0"))
        circuit_id = str(circuit.get("circuit_id", ""))
        raw_analysis = circuit.get("analysis", {})
        raw_components = circuit.get("components", [])
        raw_connections = circuit.get("connections", [])
        raw_junctions = circuit.get("junctions", [])
    else:
        schema_version = str(getattr(circuit, "schema_version", "1.0"))
        circuit_id = str(getattr(circuit, "circuit_id", ""))
        raw_analysis = getattr(circuit, "analysis", None)
        raw_components = getattr(circuit, "components", [])
        raw_connections = getattr(circuit, "connections", [])
        raw_junctions = getattr(circuit, "junctions", [])

    # Normalize analysis
    if isinstance(raw_analysis, dict):
        mode = raw_analysis.get("mode", "dc")
        ac_frequency_hz = raw_analysis.get("ac_frequency_hz")
        t_stop_s = raw_analysis.get("t_stop_s")
        t_step_s = raw_analysis.get("t_step_s")
    elif raw_analysis is not None:
        mode = getattr(raw_analysis, "mode", "dc")
        ac_frequency_hz = getattr(raw_analysis, "ac_frequency_hz", None)
        t_stop_s = getattr(raw_analysis, "t_stop_s", None)
        t_step_s = getattr(raw_analysis, "t_step_s", None)
    else:
        mode = "dc"
        ac_frequency_hz = None
        t_stop_s = None
        t_step_s = None

    analysis = {
        "ac_frequency_hz": ac_frequency_hz,
        "mode": mode,
        "t_step_s": t_step_s,
        "t_stop_s": t_stop_s,
    }

    # Normalize components
    components = []
    for comp in raw_components:
        if isinstance(comp, dict):
            comp_id = str(comp.get("id", ""))
            comp_type = str(comp.get("type", ""))
            raw_terminals = comp.get("terminals", [])
            raw_parameters = comp.get("parameters", {})
        else:
            comp_id = str(getattr(comp, "id", ""))
            comp_type = str(getattr(comp, "type", ""))
            raw_terminals = getattr(comp, "terminals", [])
            raw_parameters = getattr(comp, "parameters", {})

        terminals = []
        for term in raw_terminals:
            if isinstance(term, dict):
                t_id = str(term.get("id", ""))
                t_order = int(term.get("order", 0))
            else:
                t_id = str(getattr(term, "id", ""))
                t_order = int(getattr(term, "order", 0))
            terminals.append({"id": t_id, "order": t_order})

        terminals.sort(key=lambda t: (t["order"], t["id"]))
        parameters = _normalize_component_parameters(comp_type, raw_parameters)

        components.append({
            "id": comp_id,
            "parameters": parameters,
            "terminals": terminals,
            "type": comp_type,
        })

    components.sort(key=lambda c: c["id"])

    # Normalize connections (undirected wires)
    connections = []
    for conn in raw_connections:
        if isinstance(conn, (list, tuple)) and len(conn) == 2:
            ep1 = _endpoint_ref_to_str(conn[0]) if isinstance(conn[0], dict) else str(conn[0])
            ep2 = _endpoint_ref_to_str(conn[1]) if isinstance(conn[1], dict) else str(conn[1])
        elif isinstance(conn, dict):
            ep1 = _endpoint_ref_to_str(conn.get("source"))
            ep2 = _endpoint_ref_to_str(conn.get("target"))
        else:
            ep1 = _endpoint_ref_to_str(getattr(conn, "source"))
            ep2 = _endpoint_ref_to_str(getattr(conn, "target"))

        # Sort endpoints within each pair to ensure undirected symmetry
        sorted_endpoints = sorted([ep1, ep2])
        connections.append(sorted_endpoints)

    connections.sort(key=lambda pair: (pair[0], pair[1]))

    # Normalize junctions
    junctions = []
    for junc in raw_junctions:
        if isinstance(junc, dict):
            j_id = str(junc.get("id", ""))
        elif isinstance(junc, str):
            j_id = junc
        else:
            j_id = str(getattr(junc, "id", ""))
        junctions.append(j_id)

    junctions.sort()

    return {
        "analysis": analysis,
        "circuit_id": circuit_id,
        "components": components,
        "connections": connections,
        "junctions": junctions,
        "schema_version": schema_version,
    }


def compute_canonical_circuit_json(circuit: Any) -> str:
    """Compute the RFC 8785 canonical JSON string for the given circuit."""
    normalized = extract_normalized_payload(circuit)
    return canonicalize_jcs(normalized)


def compute_circuit_fingerprint(circuit: Any) -> str:
    """Compute the deterministic SHA-256 hex digest for the given circuit."""
    canonical_json = compute_canonical_circuit_json(circuit)
    return hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()
