"""Deterministic electrical graph and connectivity reconstruction."""

from collections import defaultdict
from dataclasses import dataclass
from typing import Literal

from app.schemas.circuit import CircuitDocument, JunctionEndpointRef, TerminalEndpointRef
from app.schemas.components import ComponentType
from app.engine.union_find import DisjointSetUnion


@dataclass(frozen=True, order=True)
class TerminalKey:
    """Immutable, hashable, canonically orderable terminal identifier."""

    component_id: str
    terminal_id: str


@dataclass(frozen=True)
class ElectricalNode:
    """A single equipotential electrical node reconstructed from explicit connections."""

    id: str
    is_ground: bool
    terminals: tuple[TerminalKey, ...]
    junction_ids: tuple[str, ...]


@dataclass(frozen=True)
class ElectricalGraph:
    """Deterministic electrical connectivity graph for a CircuitDocument."""

    circuit_id: str
    nodes: dict[str, ElectricalNode]
    terminal_to_node: dict[TerminalKey, str]
    junction_to_node: dict[str, str]
    ground_node_ids: tuple[str, ...]

    def get_component_nodes(self, component_id: str, terminal_ids: list[str]) -> list[str]:
        """Return node IDs for a component's terminals in the given order."""
        return [
            self.terminal_to_node[TerminalKey(component_id=component_id, terminal_id=tid)]
            for tid in terminal_ids
        ]


_ElementKey = tuple[Literal["T"], str, str] | tuple[Literal["J"], str]


def _endpoint_to_key(endpoint: TerminalEndpointRef | JunctionEndpointRef) -> _ElementKey:
    if isinstance(endpoint, TerminalEndpointRef):
        return ("T", endpoint.component_id, endpoint.terminal_id)
    return ("J", endpoint.junction_id)


def build_electrical_graph(circuit: CircuitDocument) -> ElectricalGraph:
    """Reconstruct electrical connectivity deterministically from explicit connections."""
    dsu: DisjointSetUnion[_ElementKey] = DisjointSetUnion()
    ground_terminals: set[TerminalKey] = set()

    for comp in circuit.components:
        is_gnd = comp.type == ComponentType.GROUND
        for term in comp.terminals:
            key: _ElementKey = ("T", comp.id, term.id)
            dsu.add(key)
            if is_gnd:
                ground_terminals.add(TerminalKey(component_id=comp.id, terminal_id=term.id))

    for junc in circuit.junctions:
        dsu.add(("J", junc.id))

    for conn in circuit.connections:
        dsu.union(_endpoint_to_key(conn.source), _endpoint_to_key(conn.target))

    # Global EDA Ground: all Ground symbols share the same global electrical reference node (0 V)
    sorted_ground_terminals = sorted(ground_terminals)
    if sorted_ground_terminals:
        primary_gnd_key: _ElementKey = (
            "T",
            sorted_ground_terminals[0].component_id,
            sorted_ground_terminals[0].terminal_id,
        )
        for g_term in sorted_ground_terminals[1:]:
            dsu.union(
                primary_gnd_key,
                ("T", g_term.component_id, g_term.terminal_id),
            )

    # Group elements by DSU root
    groups: dict[_ElementKey, tuple[list[TerminalKey], list[str]]] = defaultdict(
        lambda: ([], [])
    )
    for comp in circuit.components:
        for term in comp.terminals:
            elem_key: _ElementKey = ("T", comp.id, term.id)
            root = dsu.find(elem_key)
            groups[root][0].append(TerminalKey(component_id=comp.id, terminal_id=term.id))

    for junc in circuit.junctions:
        elem_key = ("J", junc.id)
        root = dsu.find(elem_key)
        groups[root][1].append(junc.id)

    # Canonicalize each group and sort groups deterministically:
    # 1. Grounded nodes first (sorted by smallest TerminalKey)
    # 2. Non-grounded nodes with terminals (sorted by smallest TerminalKey)
    # 3. Isolated junction-only nodes (sorted by smallest junction_id)
    canonical_groups: list[tuple[bool, tuple[TerminalKey, ...], tuple[str, ...]]] = []
    for terms_list, juncs_list in groups.values():
        sorted_terms = tuple(sorted(terms_list))
        sorted_juncs = tuple(sorted(juncs_list))
        is_ground = any(t in ground_terminals for t in sorted_terms)
        canonical_groups.append((is_ground, sorted_terms, sorted_juncs))

    def _group_sort_key(
        item: tuple[bool, tuple[TerminalKey, ...], tuple[str, ...]],
    ) -> tuple[int, int, tuple[str, str], str]:
        is_ground, terms, juncs = item
        ground_rank = 0 if is_ground else 1
        has_terms_rank = 0 if terms else 1
        first_term = (terms[0].component_id, terms[0].terminal_id) if terms else ("", "")
        first_junc = juncs[0] if juncs else ""
        return (ground_rank, has_terms_rank, first_term, first_junc)

    canonical_groups.sort(key=_group_sort_key)

    nodes: dict[str, ElectricalNode] = {}
    terminal_to_node: dict[TerminalKey, str] = {}
    junction_to_node: dict[str, str] = {}
    ground_node_ids: list[str] = []

    for idx, (is_ground, sorted_terms, sorted_juncs) in enumerate(canonical_groups):
        node_id = f"n{idx}"
        node = ElectricalNode(
            id=node_id,
            is_ground=is_ground,
            terminals=sorted_terms,
            junction_ids=sorted_juncs,
        )
        nodes[node_id] = node
        if is_ground:
            ground_node_ids.append(node_id)
        for t in sorted_terms:
            terminal_to_node[t] = node_id
        for j in sorted_juncs:
            junction_to_node[j] = node_id

    return ElectricalGraph(
        circuit_id=circuit.circuit_id,
        nodes=nodes,
        terminal_to_node=terminal_to_node,
        junction_to_node=junction_to_node,
        ground_node_ids=tuple(ground_node_ids),
    )
