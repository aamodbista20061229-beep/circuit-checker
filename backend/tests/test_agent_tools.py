"""Automated tests for WorkingCopy and the 22 typed domain tools."""

import pytest
from app.schemas.circuit import AnalysisConfig, AnalysisMode, CircuitDocument, CircuitMetadata
from app.agent.working_copy import WorkingCopy
from app.agent.tools import execute_tool, ToolRegistry


@pytest.fixture
def empty_doc() -> CircuitDocument:
    return CircuitDocument(
        circuit_id="test_circ",
        metadata=CircuitMetadata(name="Test Circuit"),
        components=[],
        connections=[],
        junctions=[],
        analysis=AnalysisConfig(mode=AnalysisMode.DC),
    )


def test_working_copy_isolation_and_dirtiness(empty_doc):
    wc = WorkingCopy(empty_doc)
    assert not wc.is_dirty

    # Adding a component marks working copy dirty
    res = execute_tool(
        "add_component",
        wc,
        {"type": "resistor", "name": "R1", "x": 100, "y": 100, "parameters": {"resistance": 1000.0}},
    )
    assert res.id.startswith("comp_")
    assert wc.is_dirty
    assert len(wc.components) == 1
    # Base document was NOT mutated
    assert len(empty_doc.components) == 0


def test_unsupported_component_type_rejection(empty_doc):
    wc = WorkingCopy(empty_doc)
    with pytest.raises(Exception):
        execute_tool("add_component", wc, {"type": "diode", "name": "D1", "x": 0, "y": 0})


def test_snapshots_and_restore(empty_doc):
    wc = WorkingCopy(empty_doc)
    execute_tool("add_component", wc, {"type": "resistor", "name": "R1", "x": 0, "y": 0})
    snap_out = execute_tool("create_snapshot", wc, {"label": "one_resistor"})
    assert snap_out.snapshot_id == "one_resistor"

    execute_tool("add_component", wc, {"type": "capacitor", "name": "C1", "x": 50, "y": 50})
    assert len(wc.components) == 2

    restore_out = execute_tool("restore_snapshot", wc, {"label": snap_out.snapshot_id})
    assert restore_out.restored
    assert len(wc.components) == 1
    assert wc.components[0].type == "resistor"


def test_calculate_component_value_formulas():
    doc = CircuitDocument(
        circuit_id="c1",
        metadata=CircuitMetadata(name="C1"),
        components=[],
        connections=[],
        junctions=[],
        analysis=AnalysisConfig(mode=AnalysisMode.DC),
    )
    wc = WorkingCopy(doc)

    # Voltage divider: Vin=10, Vout=5, R1=1000 -> R2=1000
    res = execute_tool(
        "calculate_component_value",
        wc,
        {"formula": "voltage_divider", "inputs": {"vin": 10.0, "vout": 5.0, "r1": 1000.0}, "series": "E24"},
    )
    assert res.exact_value == 1000.0
    assert res.nearest_standard_value == 1000.0

    # RC cutoff: fc=1000Hz, C=100nF (1e-7 F) -> R = 1 / (2*pi*fc*C) = 1591.55
    res_rc = execute_tool(
        "calculate_component_value",
        wc,
        {"formula": "rc_cutoff", "inputs": {"cutoff_hz": 1000.0, "capacitance": 1e-7}, "series": "E24"},
    )
    assert abs(res_rc.exact_value - 1591.55) < 1.0
    assert res_rc.nearest_standard_value == 1600.0  # nearest E24 is 1.6k


def test_circuit_construction_validation_and_simulation(empty_doc):
    wc = WorkingCopy(empty_doc)

    # Build a simple closed DC circuit: 10V DC source + 1k resistor + Ground
    # 1. DC voltage source
    src = execute_tool(
        "add_component",
        wc,
        {"type": "dc_voltage_source", "name": "V1", "x": 0, "y": 0, "parameters": {"voltage": 10.0}},
    )
    # 2. Resistor
    r1 = execute_tool(
        "add_component",
        wc,
        {"type": "resistor", "name": "R1", "x": 100, "y": 0, "parameters": {"resistance": 1000.0}},
    )
    # 3. Ground
    gnd = execute_tool(
        "add_component",
        wc,
        {"type": "ground", "name": "GND1", "x": 0, "y": 100, "parameters": {}},
    )

    # Wire source t2 to r1 t1
    execute_tool(
        "connect_terminals",
        wc,
        {
            "from_component_id": src.id,
            "from_terminal_id": "t2",
            "to_component_id": r1.id,
            "to_terminal_id": "t1",
        },
    )
    # Wire r1 t2 to gnd t1
    execute_tool(
        "connect_terminals",
        wc,
        {
            "from_component_id": r1.id,
            "from_terminal_id": "t2",
            "to_component_id": gnd.id,
            "to_terminal_id": "t1",
        },
    )
    # Wire src t1 to gnd t1
    execute_tool(
        "connect_terminals",
        wc,
        {
            "from_component_id": src.id,
            "from_terminal_id": "t1",
            "to_component_id": gnd.id,
            "to_terminal_id": "t1",
        },
    )

    # Validate
    val = execute_tool("validate_circuit", wc, {})
    assert val.is_valid, f"Validation failed: {val.diagnostics}"

    # Run simulation
    sim = execute_tool("run_simulation", wc, {"mode": "dc"})
    assert sim.status == "completed"

    # Inspect results
    inspect_out = execute_tool(
        "inspect_simulation_results",
        wc,
        {"quantity": "branch_current", "target_id": r1.id},
    )
    assert inspect_out.value is not None

    # Evaluate design objective: current through r1 is ~0.01A (10mA)
    eval_out = execute_tool(
        "evaluate_design_objective",
        wc,
        {
            "objective_type": "target_current",
            "target_id": r1.id,
            "target_value": 0.01,
            "tolerance_pct": 5.0,
        },
    )
    assert eval_out.satisfied


def test_circuit_diff_generation(empty_doc):
    wc = WorkingCopy(empty_doc)
    execute_tool(
        "add_component",
        wc,
        {"type": "resistor", "name": "R1", "x": 100, "y": 100, "parameters": {"resistance": 2200.0}},
    )
    diff = wc.generate_semantic_diff()
    assert len(diff.added_components) == 1
    assert diff.added_components[0].type == "resistor"
    assert diff.added_components[0].properties["resistance"] == 2200.0


def test_get_circuit_topology_empty_circuit(empty_doc):
    """Verify get_circuit_topology behaves correctly on empty circuits."""
    wc = WorkingCopy(empty_doc)
    res = execute_tool("get_circuit_topology", wc, {})
    assert res.node_count == 0
    assert res.nodes == []
    assert res.ground_node is None
    assert res.floating_terminals == []

    # Serialization test
    dumped = res.model_dump()
    assert dumped == {
        "node_count": 0,
        "nodes": [],
        "ground_node": None,
        "floating_terminals": [],
    }


def test_get_circuit_topology_disconnected_and_floating(empty_doc):
    """Verify disconnected components produce floating terminals and correct node count."""
    wc = WorkingCopy(empty_doc)
    r1 = execute_tool("add_component", wc, {"type": "resistor", "name": "R1", "x": 0, "y": 0, "parameters": {"resistance": 1000.0}})
    c1 = execute_tool("add_component", wc, {"type": "capacitor", "name": "C1", "x": 100, "y": 0, "parameters": {"capacitance": 1e-6}})

    res = execute_tool("get_circuit_topology", wc, {})
    assert res.node_count == 4
    assert res.ground_node is None
    expected_floating = sorted([f"{r1.id}.t1", f"{r1.id}.t2", f"{c1.id}.t1", f"{c1.id}.t2"])
    assert sorted(res.floating_terminals) == expected_floating

    # Each node has 1 terminal and is not ground
    for n in res.nodes:
        assert not n["is_ground"]
        assert len(n["terminals"]) == 1
        assert n["junctions"] == []

    dumped = res.model_dump()
    assert dumped["node_count"] == 4
    assert len(dumped["nodes"]) == 4
    assert dumped["ground_node"] is None


def test_get_circuit_topology_connected_terminals_and_ground(empty_doc):
    """Verify get_circuit_topology with connected terminals, ground reference, and node inspection."""
    wc = WorkingCopy(empty_doc)
    src = execute_tool("add_component", wc, {"type": "dc_voltage_source", "name": "V1", "x": 0, "y": 0, "parameters": {"voltage": 10.0}})
    r1 = execute_tool("add_component", wc, {"type": "resistor", "name": "R1", "x": 100, "y": 0, "parameters": {"resistance": 1000.0}})
    gnd = execute_tool("add_component", wc, {"type": "ground", "name": "GND1", "x": 0, "y": 100, "parameters": {}})

    # Wire src.t2 -> r1.t1
    execute_tool("connect_terminals", wc, {
        "from_component_id": src.id, "from_terminal_id": "t2",
        "to_component_id": r1.id, "to_terminal_id": "t1",
    })
    # Wire r1.t2 -> gnd.t1
    execute_tool("connect_terminals", wc, {
        "from_component_id": r1.id, "from_terminal_id": "t2",
        "to_component_id": gnd.id, "to_terminal_id": "t1",
    })
    # Wire src.t1 -> gnd.t1
    execute_tool("connect_terminals", wc, {
        "from_component_id": src.id, "from_terminal_id": "t1",
        "to_component_id": gnd.id, "to_terminal_id": "t1",
    })

    res = execute_tool("get_circuit_topology", wc, {})
    assert res.node_count == 2
    assert res.ground_node is not None
    assert res.floating_terminals == []

    # Find ground and non-ground nodes
    ground_node = next(n for n in res.nodes if n["node_id"] == res.ground_node)
    assert ground_node["is_ground"] is True
    # Ground node contains gnd.t1, r1.t2, and src.t1
    assert f"{gnd.id}.t1" in ground_node["terminals"]
    assert f"{r1.id}.t2" in ground_node["terminals"]
    assert f"{src.id}.t1" in ground_node["terminals"]

    non_ground_node = next(n for n in res.nodes if n["node_id"] != res.ground_node)
    assert non_ground_node["is_ground"] is False
    assert f"{src.id}.t2" in non_ground_node["terminals"]
    assert f"{r1.id}.t1" in non_ground_node["terminals"]

    # Verify get_node_connections tool for both nodes
    gnd_conn = execute_tool("get_node_connections", wc, {"node_id": res.ground_node})
    assert gnd_conn.is_ground is True
    assert set(gnd_conn.terminals) == set(ground_node["terminals"])

    non_gnd_conn = execute_tool("get_node_connections", wc, {"node_id": non_ground_node["node_id"]})
    assert non_gnd_conn.is_ground is False
    assert set(non_gnd_conn.terminals) == set(non_ground_node["terminals"])

    # Serialization test
    dumped = res.model_dump()
    assert dumped["ground_node"] == res.ground_node
    assert len(dumped["floating_terminals"]) == 0


def test_get_circuit_topology_multiple_connected_components(empty_doc):
    """Verify junction-connected multi-component topology and floating terminal identification."""
    wc = WorkingCopy(empty_doc)
    r1 = execute_tool("add_component", wc, {"type": "resistor", "name": "R1", "x": 0, "y": 0, "parameters": {"resistance": 100.0}})
    r2 = execute_tool("add_component", wc, {"type": "resistor", "name": "R2", "x": 100, "y": 0, "parameters": {"resistance": 200.0}})
    r3 = execute_tool("add_component", wc, {"type": "resistor", "name": "R3", "x": 200, "y": 0, "parameters": {"resistance": 300.0}})

    # Add a junction
    junc = execute_tool("add_junction", wc, {"x": 100, "y": 50})

    # Connect R1.t2, R2.t1, R3.t1 to the junction
    execute_tool("connect_to_junction", wc, {
        "endpoint_component_id": r1.id, "endpoint_terminal_id": "t2", "target_junction_id": junc.junction_id
    })
    execute_tool("connect_to_junction", wc, {
        "endpoint_component_id": r2.id, "endpoint_terminal_id": "t1", "target_junction_id": junc.junction_id
    })
    execute_tool("connect_to_junction", wc, {
        "endpoint_component_id": r3.id, "endpoint_terminal_id": "t1", "target_junction_id": junc.junction_id
    })

    res = execute_tool("get_circuit_topology", wc, {})
    # 3 floating terminals (R1.t1, R2.t2, R3.t2) + 1 shared junction node = 4 nodes total
    assert res.node_count == 4
    assert sorted(res.floating_terminals) == sorted([f"{r1.id}.t1", f"{r2.id}.t2", f"{r3.id}.t2"])

    # Locate the junction node
    j_node = next(n for n in res.nodes if junc.junction_id in n["junctions"])
    assert len(j_node["terminals"]) == 3
    assert f"{r1.id}.t2" in j_node["terminals"]
    assert f"{r2.id}.t1" in j_node["terminals"]
    assert f"{r3.id}.t1" in j_node["terminals"]

    # Serialization test
    dumped = res.model_dump()
    assert dumped["node_count"] == 4


def test_find_subcircuits_regression(empty_doc):
    """Verify find_subcircuits correctly groups components into disjoint subcircuits without errors."""
    wc = WorkingCopy(empty_doc)
    # Subcircuit 1: R1 and R2 connected
    r1 = execute_tool("add_component", wc, {"type": "resistor", "name": "R1", "x": 0, "y": 0, "parameters": {"resistance": 100.0}})
    r2 = execute_tool("add_component", wc, {"type": "resistor", "name": "R2", "x": 50, "y": 0, "parameters": {"resistance": 200.0}})
    execute_tool("connect_terminals", wc, {
        "from_component_id": r1.id, "from_terminal_id": "t2",
        "to_component_id": r2.id, "to_terminal_id": "t1",
    })

    # Subcircuit 2: C1 and C2 connected
    c1 = execute_tool("add_component", wc, {"type": "capacitor", "name": "C1", "x": 0, "y": 100, "parameters": {"capacitance": 1e-6}})
    c2 = execute_tool("add_component", wc, {"type": "capacitor", "name": "C2", "x": 50, "y": 100, "parameters": {"capacitance": 2e-6}})
    execute_tool("connect_terminals", wc, {
        "from_component_id": c1.id, "from_terminal_id": "t2",
        "to_component_id": c2.id, "to_terminal_id": "t1",
    })

    res = execute_tool("find_subcircuits", wc, {})
    assert res.subcircuit_count == 2
    groups = [set(g) for g in res.subcircuits]
    assert {r1.id, r2.id} in groups
    assert {c1.id, c2.id} in groups

