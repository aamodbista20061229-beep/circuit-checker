"""Comprehensive Phase 2 tests for Guest Sessions, Invitations, and Project RBAC Enforcement."""

from fastapi.testclient import TestClient
import pytest


def _two_terms(cid: str) -> list[dict]:
    return [
        {"id": f"{cid}_1", "name": "1", "order": 0},
        {"id": f"{cid}_2", "name": "2", "order": 1},
    ]


def _term_ref(cid: str, tid: str) -> dict:
    return {"kind": "terminal", "component_id": cid, "terminal_id": tid}


def _junc_ref(jid: str) -> dict:
    return {"kind": "junction", "junction_id": jid}


def _valid_circuit(voltage: float = 5.0) -> dict:
    return {
        "schema_version": "1.0",
        "circuit_id": "test_circuit",
        "metadata": {"name": "Test Circuit"},
        "analysis": {"mode": "dc"},
        "components": [
            {
                "id": "V1",
                "designator": "V1",
                "type": "dc_voltage_source",
                "parameters": {"voltage": voltage},
                "terminals": _two_terms("V1"),
            },
            {
                "id": "R1",
                "designator": "R1",
                "type": "resistor",
                "parameters": {"resistance": 100.0},
                "terminals": _two_terms("R1"),
            },
            {
                "id": "GND1",
                "designator": "GND1",
                "type": "ground",
                "parameters": {},
                "terminals": [{"id": "g", "name": "gnd", "order": 0}],
            },
        ],
        "junctions": [{"id": "j0"}],
        "connections": [
            {"id": "w1", "source": _term_ref("V1", "V1_1"), "target": _term_ref("R1", "R1_1")},
            {"id": "w2", "source": _term_ref("R1", "R1_2"), "target": _junc_ref("j0")},
            {"id": "w3", "source": _term_ref("V1", "V1_2"), "target": _junc_ref("j0")},
            {"id": "w4", "source": _term_ref("GND1", "g"), "target": _junc_ref("j0")},
        ],
    }


# ============================================================================
# 1. GUEST SESSIONS API TESTS
# ============================================================================


def test_create_guest_session_default_and_custom_name(client: TestClient):
    # 1. Default guest creation
    resp = client.post("/api/v1/sessions/guest")
    assert resp.status_code == 201
    data = resp.json()
    assert "session_token" in data
    assert len(data["session_token"]) >= 32
    assert data["session"]["display_name"] == "Guest"
    assert data["session"]["is_legacy"] is False
    assert data["default_workspace_id"] is not None

    # 2. Custom display name with whitespace stripping
    resp_custom = client.post(
        "/api/v1/sessions/guest",
        json={"display_name": "  Alice_Engineer-99  "},
    )
    assert resp_custom.status_code == 201
    custom_data = resp_custom.json()
    assert custom_data["session"]["display_name"] == "Alice_Engineer-99"

    # 3. Invalid display name with script tags raises 400
    resp_invalid = client.post(
        "/api/v1/sessions/guest",
        json={"display_name": "<script>alert('xss')</script>"},
    )
    assert resp_invalid.status_code == 400
    assert resp_invalid.json()["error"]["code"] == "INVALID_DISPLAY_NAME"


def test_session_me_headers_and_patch(client: TestClient):
    resp = client.post("/api/v1/sessions/guest", json={"display_name": "Bob"})
    token = resp.json()["session_token"]
    session_id = resp.json()["session"]["session_id"]

    # 1. Access with X-Session-Token
    res1 = client.get("/api/v1/sessions/me", headers={"X-Session-Token": token})
    assert res1.status_code == 200
    assert res1.json()["session_id"] == session_id
    assert res1.json()["display_name"] == "Bob"

    # 2. Access with Authorization: Bearer
    res2 = client.get("/api/v1/sessions/me", headers={"Authorization": f"Bearer {token}"})
    assert res2.status_code == 200
    assert res2.json()["session_id"] == session_id

    # 3. Patch display name
    patch_res = client.patch(
        "/api/v1/sessions/me",
        headers={"X-Session-Token": token},
        json={"display_name": "Robert Engineer"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["display_name"] == "Robert Engineer"

    # Verify updated
    get_res = client.get("/api/v1/sessions/me", headers={"X-Session-Token": token})
    assert get_res.json()["display_name"] == "Robert Engineer"


def test_session_delete_revocation(client: TestClient):
    resp = client.post("/api/v1/sessions/guest")
    token = resp.json()["session_token"]

    # Delete (revoke) session
    del_res = client.delete("/api/v1/sessions/me", headers={"X-Session-Token": token})
    assert del_res.status_code == 204

    # Subsequent request with same token must return 401
    followup = client.get("/api/v1/sessions/me", headers={"X-Session-Token": token})
    assert followup.status_code == 401
    assert followup.json()["error"]["code"] == "SESSION_REVOKED"


def test_session_rotation(client: TestClient):
    resp = client.post("/api/v1/sessions/guest", json={"display_name": "RotatingUser"})
    old_token = resp.json()["session_token"]
    session_id = resp.json()["session"]["session_id"]

    # Rotate token
    rot_res = client.post("/api/v1/sessions/rotate", headers={"X-Session-Token": old_token})
    assert rot_res.status_code == 200
    new_token = rot_res.json()["session_token"]
    assert new_token != old_token
    assert rot_res.json()["session"]["session_id"] == session_id

    # Old token fails
    assert client.get("/api/v1/sessions/me", headers={"X-Session-Token": old_token}).status_code == 401

    # New token succeeds
    me_res = client.get("/api/v1/sessions/me", headers={"X-Session-Token": new_token})
    assert me_res.status_code == 200
    assert me_res.json()["display_name"] == "RotatingUser"


def test_unauthenticated_session_endpoints(client: TestClient):
    assert client.get("/api/v1/sessions/me").status_code == 401
    assert client.patch("/api/v1/sessions/me", json={"display_name": "Test"}).status_code == 401
    assert client.delete("/api/v1/sessions/me").status_code == 401
    assert client.post("/api/v1/sessions/rotate").status_code == 401


# ============================================================================
# 2. INVITATIONS API TESTS
# ============================================================================


def test_project_invitation_lifecycle(client: TestClient):
    # User A creates guest session and a project
    user_a = client.post("/api/v1/sessions/guest", json={"display_name": "Alice"}).json()
    token_a = user_a["session_token"]

    proj_res = client.post(
        "/api/v1/projects",
        headers={"X-Session-Token": token_a},
        json={"name": "Alice Project", "circuit": _valid_circuit(10.0)},
    )
    assert proj_res.status_code == 201
    project_id = proj_res.json()["id"]

    # Alice creates a project invitation with role="editor" and max_uses=2
    inv_res = client.post(
        f"/api/v1/projects/{project_id}/invitations",
        headers={"X-Session-Token": token_a},
        json={"role": "editor", "max_uses": 2, "expiry_days": 3},
    )
    assert inv_res.status_code == 201
    inv_data = inv_res.json()
    inv_token = inv_data["invitation_token"]
    inv_id = inv_data["invitation_id"]

    # Public preview without authentication
    prev_res = client.get(f"/api/v1/invitations/{inv_token}/preview")
    assert prev_res.status_code == 200
    prev_data = prev_res.json()
    assert prev_data["target_project_id"] == project_id
    assert prev_data["project_name"] == "Alice Project"
    assert prev_data["inviter_display_name"] == "Alice"
    assert prev_data["role"] == "editor"

    # User B (Guest) accepts the invitation
    user_b = client.post("/api/v1/sessions/guest", json={"display_name": "Bob"}).json()
    token_b = user_b["session_token"]

    accept_b = client.post(
        "/api/v1/invitations/accept",
        headers={"X-Session-Token": token_b},
        json={"token": inv_token},
    )
    assert accept_b.status_code == 200
    assert accept_b.json()["role"] == "editor"

    # Bob can now view and edit the project
    get_proj_b = client.get(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": token_b})
    assert get_proj_b.status_code == 200

    put_proj_b = client.put(
        f"/api/v1/projects/{project_id}",
        headers={"X-Session-Token": token_b},
        json={
            "name": "Alice Project (Edited by Bob)",
            "circuit": _valid_circuit(12.0),
            "expected_revision": 1,
        },
    )
    assert put_proj_b.status_code == 200
    assert put_proj_b.json()["current_revision"] == 2

    # User C accepts (second use of max_uses=2)
    user_c = client.post("/api/v1/sessions/guest", json={"display_name": "Charlie"}).json()
    token_c = user_c["session_token"]

    accept_c = client.post(
        "/api/v1/invitations/accept",
        headers={"X-Session-Token": token_c},
        json={"token": inv_token},
    )
    assert accept_c.status_code == 200

    # User D attempts to accept (exhausted)
    user_d = client.post("/api/v1/sessions/guest", json={"display_name": "David"}).json()
    token_d = user_d["session_token"]

    accept_d = client.post(
        "/api/v1/invitations/accept",
        headers={"X-Session-Token": token_d},
        json={"token": inv_token},
    )
    assert accept_d.status_code == 410
    assert accept_d.json()["error"]["code"] == "INVITATION_EXHAUSTED"

    # Preview now also indicates exhausted
    prev_exhausted = client.get(f"/api/v1/invitations/{inv_token}/preview")
    assert prev_exhausted.status_code == 410
    assert prev_exhausted.json()["error"]["code"] == "INVITATION_EXHAUSTED"


def test_invitation_revocation(client: TestClient):
    # User A creates project and invitation
    user_a = client.post("/api/v1/sessions/guest").json()
    token_a = user_a["session_token"]

    proj = client.post(
        "/api/v1/projects",
        headers={"X-Session-Token": token_a},
        json={"name": "Project for Revocation", "circuit": _valid_circuit()},
    ).json()
    project_id = proj["id"]

    inv = client.post(
        f"/api/v1/projects/{project_id}/invitations",
        headers={"X-Session-Token": token_a},
        json={"role": "viewer"},
    ).json()
    inv_token = inv["invitation_token"]
    inv_id = inv["invitation_id"]

    # List invitations
    list_invs = client.get(
        f"/api/v1/projects/{project_id}/invitations",
        headers={"X-Session-Token": token_a},
    )
    assert list_invs.status_code == 200
    assert any(i["id"] == inv_id for i in list_invs.json())

    # Revoke invitation
    revoke_res = client.delete(
        f"/api/v1/invitations/{inv_id}",
        headers={"X-Session-Token": token_a},
    )
    assert revoke_res.status_code == 204

    # Preview returns 410 INVITATION_REVOKED
    prev_rev = client.get(f"/api/v1/invitations/{inv_token}/preview")
    assert prev_rev.status_code == 410
    assert prev_rev.json()["error"]["code"] == "INVITATION_REVOKED"

    # Accept returns 410 INVITATION_REVOKED
    user_b = client.post("/api/v1/sessions/guest").json()
    acc_res = client.post(
        "/api/v1/invitations/accept",
        headers={"X-Session-Token": user_b["session_token"]},
        json={"token": inv_token},
    )
    assert acc_res.status_code == 410
    assert acc_res.json()["error"]["code"] == "INVITATION_REVOKED"


# ============================================================================
# 3. RBAC ENFORCEMENT ON PROJECTS & SIMULATION
# ============================================================================


def test_project_rbac_matrix_viewer_editor_owner(client: TestClient):
    # Owner creates project
    owner = client.post("/api/v1/sessions/guest", json={"display_name": "Owner"}).json()
    owner_token = owner["session_token"]

    p_res = client.post(
        "/api/v1/projects",
        headers={"X-Session-Token": owner_token},
        json={"name": "Matrix Project", "circuit": _valid_circuit(5.0)},
    )
    project_id = p_res.json()["id"]

    # Invite Viewer
    v_inv = client.post(
        f"/api/v1/projects/{project_id}/invitations",
        headers={"X-Session-Token": owner_token},
        json={"role": "viewer"},
    ).json()
    viewer = client.post("/api/v1/sessions/guest", json={"display_name": "Viewer"}).json()
    viewer_token = viewer["session_token"]
    client.post(
        "/api/v1/invitations/accept",
        headers={"X-Session-Token": viewer_token},
        json={"token": v_inv["invitation_token"]},
    )

    # Invite Editor
    e_inv = client.post(
        f"/api/v1/projects/{project_id}/invitations",
        headers={"X-Session-Token": owner_token},
        json={"role": "editor"},
    ).json()
    editor = client.post("/api/v1/sessions/guest", json={"display_name": "Editor"}).json()
    editor_token = editor["session_token"]
    client.post(
        "/api/v1/invitations/accept",
        headers={"X-Session-Token": editor_token},
        json={"token": e_inv["invitation_token"]},
    )

    # Uninvited User
    outsider = client.post("/api/v1/sessions/guest", json={"display_name": "Outsider"}).json()
    outsider_token = outsider["session_token"]

    # --- A. Uninvited User (404 on all endpoints to prevent IDOR leaks) ---
    assert client.get(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": outsider_token}).status_code == 404
    assert client.put(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": outsider_token}, json={"circuit": _valid_circuit(), "expected_revision": 1}).status_code == 404
    assert client.delete(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": outsider_token}).status_code == 404
    assert client.post(f"/api/v1/projects/{project_id}/validate", headers={"X-Session-Token": outsider_token}).status_code == 404
    assert client.post(f"/api/v1/projects/{project_id}/simulate", headers={"X-Session-Token": outsider_token}, json={}).status_code == 404

    # --- B. Viewer ---
    # Allowed: GET project, Validate project
    v_get = client.get(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": viewer_token})
    assert v_get.status_code == 200
    assert v_get.json()["name"] == "Matrix Project"

    v_val = client.post(f"/api/v1/projects/{project_id}/validate", headers={"X-Session-Token": viewer_token})
    assert v_val.status_code == 200
    assert v_val.json()["is_valid"] is True

    # Blocked: PUT (403), DELETE (403), Simulate (403 - cannot persist runs)
    v_put = client.put(
        f"/api/v1/projects/{project_id}",
        headers={"X-Session-Token": viewer_token},
        json={"circuit": _valid_circuit(), "expected_revision": 1},
    )
    assert v_put.status_code == 403
    assert v_put.json()["error"]["code"] == "INSUFFICIENT_PERMISSIONS"

    v_del = client.delete(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": viewer_token})
    assert v_del.status_code == 403

    v_sim = client.post(f"/api/v1/projects/{project_id}/simulate", headers={"X-Session-Token": viewer_token}, json={})
    assert v_sim.status_code == 403

    # --- C. Editor ---
    # Allowed: GET, Validate, PUT, Simulate
    e_get = client.get(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": editor_token})
    assert e_get.status_code == 200

    e_val = client.post(f"/api/v1/projects/{project_id}/validate", headers={"X-Session-Token": editor_token})
    assert e_val.status_code == 200

    e_put = client.put(
        f"/api/v1/projects/{project_id}",
        headers={"X-Session-Token": editor_token},
        json={"circuit": _valid_circuit(8.0), "expected_revision": 1},
    )
    assert e_put.status_code == 200
    assert e_put.json()["current_revision"] == 2

    e_sim = client.post(f"/api/v1/projects/{project_id}/simulate", headers={"X-Session-Token": editor_token}, json={})
    assert e_sim.status_code == 200
    assert e_sim.json()["status"] == "completed"

    # Blocked: DELETE (403)
    e_del = client.delete(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": editor_token})
    assert e_del.status_code == 403

    # --- D. Owner ---
    # Can DELETE project
    o_del = client.delete(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": owner_token})
    assert o_del.status_code == 204

    # Now project is deleted (404 for all)
    assert client.get(f"/api/v1/projects/{project_id}", headers={"X-Session-Token": owner_token}).status_code == 404


def test_project_listing_filtered_by_access(client: TestClient):
    owner = client.post("/api/v1/sessions/guest", json={"display_name": "ListOwner"}).json()
    o_token = owner["session_token"]

    p1 = client.post(
        "/api/v1/projects",
        headers={"X-Session-Token": o_token},
        json={"name": "Project One", "circuit": _valid_circuit()},
    ).json()

    p2 = client.post(
        "/api/v1/projects",
        headers={"X-Session-Token": o_token},
        json={"name": "Project Two", "circuit": _valid_circuit()},
    ).json()

    # Guest user
    guest = client.post("/api/v1/sessions/guest", json={"display_name": "InvitedGuest"}).json()
    g_token = guest["session_token"]

    # Initially guest has only their own default workspace and 0 projects
    list_initial = client.get("/api/v1/projects", headers={"X-Session-Token": g_token}).json()
    assert len(list_initial) == 0

    # Invite guest to Project One ONLY
    inv = client.post(
        f"/api/v1/projects/{p1['id']}/invitations",
        headers={"X-Session-Token": o_token},
        json={"role": "viewer"},
    ).json()
    client.post(
        "/api/v1/invitations/accept",
        headers={"X-Session-Token": g_token},
        json={"token": inv["invitation_token"]},
    )

    # Now guest sees Project One, but NOT Project Two!
    list_after = client.get("/api/v1/projects", headers={"X-Session-Token": g_token}).json()
    project_ids = [p["id"] for p in list_after]
    assert p1["id"] in project_ids
    assert p2["id"] not in project_ids


def test_legacy_workspace_token_full_compatibility(client: TestClient):
    # 1. Create workspace via legacy endpoint
    ws_res = client.post("/api/v1/workspaces", json={"name": "Legacy WS"})
    assert ws_res.status_code == 201
    ws_token = ws_res.json()["workspace_token"]

    # 2. Create project using X-Workspace-Token
    p_res = client.post(
        "/api/v1/projects",
        headers={"X-Workspace-Token": ws_token},
        json={"name": "Legacy Project", "circuit": _valid_circuit()},
    )
    assert p_res.status_code == 201
    p_id = p_res.json()["id"]

    # 3. Simulate project using X-Workspace-Token
    sim_res = client.post(
        f"/api/v1/projects/{p_id}/simulate",
        headers={"X-Workspace-Token": ws_token},
        json={},
    )
    assert sim_res.status_code == 200
    assert sim_res.json()["status"] == "completed"

    # 4. Invalid X-Workspace-Token returns 403
    inv_res = client.get(
        f"/api/v1/projects/{p_id}",
        headers={"X-Workspace-Token": "invalid-token-12345"},
    )
    assert inv_res.status_code == 403
    assert inv_res.json()["error"]["code"] == "INVALID_WORKSPACE_TOKEN"

    # 5. Delete project using X-Workspace-Token
    del_res = client.delete(f"/api/v1/projects/{p_id}", headers={"X-Workspace-Token": ws_token})
    assert del_res.status_code == 204


def test_invitation_preview_post_and_redaction(client: TestClient):
    """Test POST /api/v1/invitations/preview, sensitive error field redaction, and legacy GET compatibility."""
    user_a = client.post("/api/v1/sessions/guest", json={"display_name": "PreviewCreator"}).json()
    token_a = user_a["session_token"]

    p_res = client.post(
        "/api/v1/projects",
        headers={"X-Session-Token": token_a},
        json={"name": "Preview Project", "circuit": _valid_circuit(12.0)},
    )
    assert p_res.status_code == 201
    p_id = p_res.json()["id"]

    inv_res = client.post(
        f"/api/v1/projects/{p_id}/invitations",
        headers={"X-Session-Token": token_a},
        json={"role": "editor", "max_uses": 5, "expiry_days": 7},
    )
    assert inv_res.status_code == 201
    inv_token = inv_res.json()["invitation_token"]
    inv_id = inv_res.json()["invitation_id"]

    # 1. POST preview success (token in body)
    post_prev = client.post("/api/v1/invitations/preview", json={"token": inv_token})
    assert post_prev.status_code == 200
    prev_data = post_prev.json()
    assert prev_data["target_project_id"] == p_id
    assert prev_data["project_name"] == "Preview Project"
    assert prev_data["role"] == "editor"
    assert prev_data["inviter_display_name"] == "PreviewCreator"

    # 2. Legacy GET preview compatibility
    get_prev = client.get(f"/api/v1/invitations/{inv_token}/preview")
    assert get_prev.status_code == 200
    assert get_prev.json() == prev_data

    # 3. Sensitive field redaction on malformed token (e.g. < 10 chars)
    short_err = client.post("/api/v1/invitations/preview", json={"token": "abc"})
    assert short_err.status_code == 422
    err_body = short_err.json()["error"]
    assert err_body["code"] == "VALIDATION_ERROR"
    # Ensure raw input token is redacted in details
    for d in err_body["details"]:
        assert "abc" not in d["message"]
        assert d["message"] == "Invalid value for sensitive field."

    # 4. Non-existent token returns 404
    not_found = client.post("/api/v1/invitations/preview", json={"token": "non_existent_token_12345"})
    assert not_found.status_code == 404
    assert not_found.json()["error"]["code"] == "INVITATION_NOT_FOUND"

    # 5. Revocation returns 410 Gone via POST preview
    client.delete(f"/api/v1/invitations/{inv_id}", headers={"X-Session-Token": token_a})
    revoked_res = client.post("/api/v1/invitations/preview", json={"token": inv_token})
    assert revoked_res.status_code == 410
    assert revoked_res.json()["error"]["code"] == "INVITATION_REVOKED"

