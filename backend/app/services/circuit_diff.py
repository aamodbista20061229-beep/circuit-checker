"""Semantic diff, inversion, precondition validation, and patch application for CircuitDocument."""

import copy
from typing import Any


def compute_circuit_semantic_diff(
    old_doc: dict[str, Any],
    new_doc: dict[str, Any],
) -> dict[str, Any]:
    """Compute field-level semantic diff between two circuit documents."""
    old_comps = {c["id"]: c for c in old_doc.get("components", [])}
    new_comps = {c["id"]: c for c in new_doc.get("components", [])}

    components_added = [new_comps[cid] for cid in new_comps if cid not in old_comps]
    components_removed = [old_comps[cid] for cid in old_comps if cid not in new_comps]
    components_modified = []
    for cid in old_comps:
        if cid in new_comps and old_comps[cid] != new_comps[cid]:
            components_modified.append({
                "id": cid,
                "old": old_comps[cid],
                "new": new_comps[cid],
            })

    old_conns = {c["id"]: c for c in old_doc.get("connections", [])}
    new_conns = {c["id"]: c for c in new_doc.get("connections", [])}

    connections_added = [new_conns[cid] for cid in new_conns if cid not in old_conns]
    connections_removed = [old_conns[cid] for cid in old_conns if cid not in new_conns]
    connections_modified = []
    for cid in old_conns:
        if cid in new_conns and old_conns[cid] != new_conns[cid]:
            connections_modified.append({
                "id": cid,
                "old": old_conns[cid],
                "new": new_conns[cid],
            })

    old_juncs = {j["id"]: j for j in old_doc.get("junctions", [])}
    new_juncs = {j["id"]: j for j in new_doc.get("junctions", [])}

    junctions_added = [new_juncs[jid] for jid in new_juncs if jid not in old_juncs]
    junctions_removed = [old_juncs[jid] for jid in old_juncs if jid not in new_juncs]
    junctions_modified = []
    for jid in old_juncs:
        if jid in new_juncs and old_juncs[jid] != new_juncs[jid]:
            junctions_modified.append({
                "id": jid,
                "old": old_juncs[jid],
                "new": new_juncs[jid],
            })

    metadata_modified = {}
    if old_doc.get("metadata") != new_doc.get("metadata"):
        metadata_modified = {
            "old": old_doc.get("metadata"),
            "new": new_doc.get("metadata"),
        }

    analysis_modified = {}
    if old_doc.get("analysis") != new_doc.get("analysis"):
        analysis_modified = {
            "old": old_doc.get("analysis"),
            "new": new_doc.get("analysis"),
        }

    return {
        "components_added": components_added,
        "components_removed": components_removed,
        "components_modified": components_modified,
        "connections_added": connections_added,
        "connections_removed": connections_removed,
        "connections_modified": connections_modified,
        "junctions_added": junctions_added,
        "junctions_removed": junctions_removed,
        "junctions_modified": junctions_modified,
        "metadata_modified": metadata_modified,
        "analysis_modified": analysis_modified,
    }


def invert_semantic_diff(diff: dict[str, Any]) -> dict[str, Any]:
    """Invert a semantic diff to create an exact undo patch."""
    meta_mod = {}
    if diff.get("metadata_modified"):
        meta_mod = {
            "old": copy.deepcopy(diff["metadata_modified"].get("new")),
            "new": copy.deepcopy(diff["metadata_modified"].get("old")),
        }

    ana_mod = {}
    if diff.get("analysis_modified"):
        ana_mod = {
            "old": copy.deepcopy(diff["analysis_modified"].get("new")),
            "new": copy.deepcopy(diff["analysis_modified"].get("old")),
        }

    return {
        "components_added": copy.deepcopy(diff.get("components_removed", [])),
        "components_removed": copy.deepcopy(diff.get("components_added", [])),
        "components_modified": [
            {"id": m["id"], "old": copy.deepcopy(m["new"]), "new": copy.deepcopy(m["old"])}
            for m in diff.get("components_modified", [])
        ],
        "connections_added": copy.deepcopy(diff.get("connections_removed", [])),
        "connections_removed": copy.deepcopy(diff.get("connections_added", [])),
        "connections_modified": [
            {"id": m["id"], "old": copy.deepcopy(m["new"]), "new": copy.deepcopy(m["old"])}
            for m in diff.get("connections_modified", [])
        ],
        "junctions_added": copy.deepcopy(diff.get("junctions_removed", [])),
        "junctions_removed": copy.deepcopy(diff.get("junctions_added", [])),
        "junctions_modified": [
            {"id": m["id"], "old": copy.deepcopy(m["new"]), "new": copy.deepcopy(m["old"])}
            for m in diff.get("junctions_modified", [])
        ],
        "metadata_modified": meta_mod,
        "analysis_modified": ana_mod,
    }


def build_undo_preconditions(forward_diff: dict[str, Any], doc_after: dict[str, Any]) -> dict[str, Any]:
    """Build exact safety preconditions for undoing a forward operation.

    To safely undo:
    - Added components must still exist, match the added parameters/position,
      and have no third-party incident connections.
    - Added connections must still exist.
    - Added junctions must still exist, match position, and have no third-party incident connections.
    - Modified components must currently match 'new' state (not modified by someone else).
    - Removed components must not currently exist.
    """
    comp_checks = []
    added_conn_ids = [c["id"] for c in forward_diff.get("connections_added", [])]

    for comp in forward_diff.get("components_added", []):
        comp_checks.append({
            "id": comp["id"],
            "must_exist": True,
            "expected_state": comp,
            "no_incident_connections": True,
            "allowed_connection_ids": added_conn_ids,
        })
    for m in forward_diff.get("components_modified", []):
        comp_checks.append({
            "id": m["id"],
            "must_exist": True,
            "expected_state": m["new"],
        })
    for comp in forward_diff.get("components_removed", []):
        comp_checks.append({
            "id": comp["id"],
            "must_exist": False,
        })

    conn_checks = []
    for conn in forward_diff.get("connections_added", []):
        conn_checks.append({
            "id": conn["id"],
            "must_exist": True,
            "expected_state": conn,
        })
    for m in forward_diff.get("connections_modified", []):
        conn_checks.append({
            "id": m["id"],
            "must_exist": True,
            "expected_state": m["new"],
        })
    for conn in forward_diff.get("connections_removed", []):
        conn_checks.append({
            "id": conn["id"],
            "must_exist": False,
        })

    junc_checks = []
    for junc in forward_diff.get("junctions_added", []):
        junc_checks.append({
            "id": junc["id"],
            "must_exist": True,
            "expected_state": junc,
            "no_incident_connections": True,
            "allowed_connection_ids": added_conn_ids,
        })
    for m in forward_diff.get("junctions_modified", []):
        junc_checks.append({
            "id": m["id"],
            "must_exist": True,
            "expected_state": m["new"],
        })
    for junc in forward_diff.get("junctions_removed", []):
        junc_checks.append({
            "id": junc["id"],
            "must_exist": False,
        })

    return {
        "components": comp_checks,
        "connections": conn_checks,
        "junctions": junc_checks,
    }


def build_redo_preconditions(forward_diff: dict[str, Any]) -> dict[str, Any]:
    """Build exact safety preconditions for re-applying a previously undone operation."""
    comp_checks = []
    for comp in forward_diff.get("components_added", []):
        comp_checks.append({
            "id": comp["id"],
            "must_exist": False,
        })
    for m in forward_diff.get("components_modified", []):
        comp_checks.append({
            "id": m["id"],
            "must_exist": True,
            "expected_state": m["old"],
        })
    for comp in forward_diff.get("components_removed", []):
        comp_checks.append({
            "id": comp["id"],
            "must_exist": True,
            "expected_state": comp,
            "no_incident_connections": True,
            "allowed_connection_ids": [],
        })

    conn_checks = []
    for conn in forward_diff.get("connections_added", []):
        conn_checks.append({
            "id": conn["id"],
            "must_exist": False,
        })
    for m in forward_diff.get("connections_modified", []):
        conn_checks.append({
            "id": m["id"],
            "must_exist": True,
            "expected_state": m["old"],
        })
    for conn in forward_diff.get("connections_removed", []):
        conn_checks.append({
            "id": conn["id"],
            "must_exist": True,
            "expected_state": conn,
        })

    junc_checks = []
    for junc in forward_diff.get("junctions_added", []):
        junc_checks.append({
            "id": junc["id"],
            "must_exist": False,
        })
    for m in forward_diff.get("junctions_modified", []):
        junc_checks.append({
            "id": m["id"],
            "must_exist": True,
            "expected_state": m["old"],
        })
    for junc in forward_diff.get("junctions_removed", []):
        junc_checks.append({
            "id": junc["id"],
            "must_exist": True,
            "expected_state": junc,
            "no_incident_connections": True,
            "allowed_connection_ids": [],
        })

    return {
        "components": comp_checks,
        "connections": conn_checks,
        "junctions": junc_checks,
    }


def evaluate_preconditions(
    current_doc: dict[str, Any],
    preconditions: dict[str, Any] | None,
) -> tuple[bool, str | None]:
    """Verify that current document matches required preconditions before mutation/undo."""
    if not preconditions:
        return True, None

    current_comps = {c["id"]: c for c in current_doc.get("components", [])}
    for check in preconditions.get("components", []):
        cid = check["id"]
        if check.get("must_exist"):
            if cid not in current_comps:
                return False, f"Undo conflict: Component '{cid}' no longer exists."
            expected = check.get("expected_state")
            if expected is not None:
                curr = current_comps[cid]
                if curr.get("parameters") != expected.get("parameters"):
                    return False, f"Undo conflict: Component '{cid}' parameters have been modified by another edit."
                if curr.get("visual") != expected.get("visual"):
                    return False, f"Undo conflict: Component '{cid}' visual or position layout has been modified."
            if check.get("no_incident_connections"):
                allowed_conns = set(check.get("allowed_connection_ids", []))
                for conn in current_doc.get("connections", []):
                    if conn.get("id") in allowed_conns:
                        continue
                    src = conn.get("source") or conn.get("from") or {}
                    tgt = conn.get("target") or conn.get("to") or {}
                    if (src.get("kind") == "terminal" and src.get("component_id") == cid) or (
                        tgt.get("kind") == "terminal" and tgt.get("component_id") == cid
                    ):
                        return (
                            False,
                            f"Undo conflict: Cannot undo placement of component '{cid}' "
                            f"because active wire '{conn.get('id')}' is connected to it.",
                        )
        else:
            if cid in current_comps:
                return False, f"Undo conflict: Component '{cid}' already exists."

    current_conns = {c["id"]: c for c in current_doc.get("connections", [])}
    for check in preconditions.get("connections", []):
        cid = check["id"]
        if check.get("must_exist"):
            if cid not in current_conns:
                return False, f"Undo conflict: Connection '{cid}' was removed or altered."
        else:
            if cid in current_conns:
                return False, f"Undo conflict: Connection '{cid}' already exists."

    current_juncs = {j["id"]: j for j in current_doc.get("junctions", [])}
    for check in preconditions.get("junctions", []):
        jid = check["id"]
        if check.get("must_exist"):
            if jid not in current_juncs:
                return False, f"Undo conflict: Junction '{jid}' no longer exists."
            expected = check.get("expected_state")
            if expected is not None:
                if current_juncs[jid].get("position") != expected.get("position"):
                    return False, f"Undo conflict: Junction '{jid}' position has been moved."
            if check.get("no_incident_connections"):
                allowed_conns = set(check.get("allowed_connection_ids", []))
                for conn in current_doc.get("connections", []):
                    if conn.get("id") in allowed_conns:
                        continue
                    src = conn.get("source") or conn.get("from") or {}
                    tgt = conn.get("target") or conn.get("to") or {}
                    if (src.get("kind") == "junction" and src.get("junction_id") == jid) or (
                        tgt.get("kind") == "junction" and tgt.get("junction_id") == jid
                    ):
                        return (
                            False,
                            f"Undo conflict: Cannot undo placement of junction '{jid}' "
                            f"because active wire '{conn.get('id')}' is connected to it.",
                        )
        else:
            if jid in current_juncs:
                return False, f"Undo conflict: Junction '{jid}' already exists."

    return True, None


def apply_semantic_diff(
    current_doc: dict[str, Any],
    diff: dict[str, Any],
) -> dict[str, Any]:
    """Apply a semantic diff/patch to produce a new circuit document dict."""
    result = copy.deepcopy(current_doc)

    comps = {c["id"]: c for c in result.get("components", [])}
    for c in diff.get("components_removed", []):
        comps.pop(c["id"], None)
    for c in diff.get("components_added", []):
        comps[c["id"]] = copy.deepcopy(c)
    for m in diff.get("components_modified", []):
        comps[m["id"]] = copy.deepcopy(m["new"])
    result["components"] = list(comps.values())

    conns = {c["id"]: c for c in result.get("connections", [])}
    for c in diff.get("connections_removed", []):
        conns.pop(c["id"], None)
    for c in diff.get("connections_added", []):
        conns[c["id"]] = copy.deepcopy(c)
    for m in diff.get("connections_modified", []):
        conns[m["id"]] = copy.deepcopy(m["new"])
    result["connections"] = list(conns.values())

    juncs = {j["id"]: j for j in result.get("junctions", [])}
    for j in diff.get("junctions_removed", []):
        juncs.pop(j["id"], None)
    for j in diff.get("junctions_added", []):
        juncs[j["id"]] = copy.deepcopy(j)
    for m in diff.get("junctions_modified", []):
        juncs[m["id"]] = copy.deepcopy(m["new"])
    result["junctions"] = list(juncs.values())

    if diff.get("metadata_modified"):
        result["metadata"] = copy.deepcopy(diff["metadata_modified"]["new"])

    if diff.get("analysis_modified"):
        result["analysis"] = copy.deepcopy(diff["analysis_modified"]["new"])

    return result
