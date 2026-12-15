"""Isolated in-memory circuit document working copy for agent execution."""

import copy
import logging
from typing import Any

from app.schemas.circuit import CircuitDocument
from app.agent.types import (
    AgentDiffModel,
    DiffAddedComponent,
    DiffModifiedComponent,
    DiffRemovedComponent,
    DiffAddedWire,
    DiffRemovedWire,
    DiffAddedJunction,
    DiffRemovedJunction,
)
from app.services.circuit_diff import (
    build_undo_preconditions,
    compute_circuit_semantic_diff,
    invert_semantic_diff,
)

logger = logging.getLogger("circuit_checker.agent.working_copy")


class WorkingCopy:
    """Manages an isolated working copy of a CircuitDocument for autonomous agent execution.

    Invariants:
    - Base circuit document is never mutated by working-copy operations.
    - All edits affect only the in-memory working copy.
    - Mutating circuit elements invalidates cached simulation results.
    - Snapshots can be captured and restored in memory.
    - Previews and final change sets are computed via semantic diff.
    """

    def __init__(self, base_circuit: CircuitDocument) -> None:
        self.base_doc: CircuitDocument = base_circuit.model_copy(deep=True)
        self.circuit_doc: CircuitDocument = base_circuit.model_copy(deep=True)
        self.snapshots: dict[str, CircuitDocument] = {
            "initial": base_circuit.model_copy(deep=True)
        }
        self.last_simulation_result: dict[str, Any] | None = None
        self._is_dirty: bool = False

    @property
    def is_dirty(self) -> bool:
        return self._is_dirty

    @property
    def components(self):
        return self.circuit_doc.components

    @property
    def wires(self):
        return self.circuit_doc.connections

    @property
    def junctions(self):
        return self.circuit_doc.junctions

    def invalidate_simulation(self) -> None:
        """Invalidate cached simulation results when topology or parameters change."""
        self.last_simulation_result = None

    def mark_mutated(self) -> None:
        """Record that a mutation has occurred on the working copy."""
        self._is_dirty = True
        self.invalidate_simulation()

    def get_document(self) -> CircuitDocument:
        """Return the current working-copy CircuitDocument."""
        return self.circuit_doc

    def to_document(self) -> CircuitDocument:
        """Alias for get_document."""
        return self.get_document()

    def get_document_dict(self) -> dict[str, Any]:
        """Return the current working-copy CircuitDocument as a plain dictionary."""
        return self.circuit_doc.model_dump()

    def get_base_dict(self) -> dict[str, Any]:
        """Return the baseline CircuitDocument as a plain dictionary."""
        return self.base_doc.model_dump()

    def compute_diff(self) -> dict[str, Any]:
        """Compute the semantic diff between base_doc and current working copy."""
        return compute_circuit_semantic_diff(
            self.get_base_dict(),
            self.get_document_dict(),
        )

    def has_changes(self) -> bool:
        """Check whether the working copy differs from the base document."""
        diff = self.compute_diff()
        return bool(
            diff.get("components_added")
            or diff.get("components_removed")
            or diff.get("components_modified")
            or diff.get("connections_added")
            or diff.get("connections_removed")
            or diff.get("connections_modified")
            or diff.get("junctions_added")
            or diff.get("junctions_removed")
            or diff.get("junctions_modified")
            or diff.get("metadata_modified")
            or diff.get("analysis_modified")
        )

    def create_snapshot(self, label: str) -> None:
        """Store a named in-memory snapshot of the current working copy."""
        if not label or not label.strip():
            raise ValueError("Snapshot label must be a non-empty string.")
        self.snapshots[label.strip()] = self.circuit_doc.model_copy(deep=True)

    def restore_snapshot(self, label: str) -> bool:
        """Restore a previously captured named snapshot."""
        clean_label = label.strip()
        if clean_label not in self.snapshots:
            return False
        self.circuit_doc = self.snapshots[clean_label].model_copy(deep=True)
        self.mark_mutated()
        return True

    def build_undo_patch(self) -> dict[str, Any]:
        """Construct the inverse semantic patch for rolling back this change set."""
        forward_diff = self.compute_diff()
        return invert_semantic_diff(forward_diff)

    def build_safety_preconditions(self) -> dict[str, Any]:
        """Build exact preconditions required to safely apply or undo this change set."""
        forward_diff = self.compute_diff()
        return build_undo_preconditions(forward_diff, self.get_document_dict())

    def generate_semantic_diff(self) -> AgentDiffModel:
        """Construct a structured AgentDiffModel representation of current changes."""
        raw_diff = self.compute_diff()

        added_comps = []
        for c in raw_diff.get("components_added", []):
            vis = c.get("visual", {}) if isinstance(c.get("visual"), dict) else {}
            pos = vis.get("position", {}) if isinstance(vis.get("position"), dict) else {"x": 0.0, "y": 0.0}
            rot = vis.get("rotation", 0.0)
            props = c.get("parameters") or c.get("properties") or {}
            added_comps.append(
                DiffAddedComponent(
                    id=c["id"],
                    type=c.get("type", "unknown"),
                    position={"x": float(pos.get("x", 0.0)), "y": float(pos.get("y", 0.0))},
                    rotation=float(rot),
                    properties=props,
                )
            )

        mod_comps = []
        for m in raw_diff.get("components_modified", []):
            old_c = m.get("old", {})
            new_c = m.get("new", {})
            old_vis = old_c.get("visual", {}) if isinstance(old_c.get("visual"), dict) else {}
            new_vis = new_c.get("visual", {}) if isinstance(new_c.get("visual"), dict) else {}
            mod_comps.append(
                DiffModifiedComponent(
                    id=m["id"],
                    type=new_c.get("type", old_c.get("type", "unknown")),
                    before_properties=old_c.get("parameters") or old_c.get("properties") or {},
                    after_properties=new_c.get("parameters") or new_c.get("properties") or {},
                    before_position={"x": float(old_vis.get("position", {}).get("x", 0.0)), "y": float(old_vis.get("position", {}).get("y", 0.0))} if "position" in old_vis else None,
                    after_position={"x": float(new_vis.get("position", {}).get("x", 0.0)), "y": float(new_vis.get("position", {}).get("y", 0.0))} if "position" in new_vis else None,
                    before_rotation=float(old_vis.get("rotation", 0.0)) if "rotation" in old_vis else None,
                    after_rotation=float(new_vis.get("rotation", 0.0)) if "rotation" in new_vis else None,
                )
            )

        rem_comps = [
            DiffRemovedComponent(id=c["id"], type=c.get("type", "unknown"))
            for c in raw_diff.get("components_removed", [])
        ]

        added_wires = [
            DiffAddedWire(id=w["id"], start=w.get("start"), end=w.get("end"))
            for w in raw_diff.get("connections_added", [])
        ]

        rem_wires = [
            DiffRemovedWire(id=w["id"])
            for w in raw_diff.get("connections_removed", [])
        ]

        added_juncs = [
            DiffAddedJunction(
                id=j["id"],
                position={"x": float(j.get("position", {}).get("x", 0.0)), "y": float(j.get("position", {}).get("y", 0.0))}
            )
            for j in raw_diff.get("junctions_added", [])
        ]

        rem_juncs = [
            DiffRemovedJunction(id=j["id"])
            for j in raw_diff.get("junctions_removed", [])
        ]

        return AgentDiffModel(
            added_components=added_comps,
            modified_components=mod_comps,
            removed_components=rem_comps,
            added_wires=added_wires,
            removed_wires=rem_wires,
            added_junctions=added_juncs,
            removed_junctions=rem_juncs,
        )

