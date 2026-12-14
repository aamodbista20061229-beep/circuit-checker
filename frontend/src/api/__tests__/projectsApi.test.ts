import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  createProject,
  listProjects,
  getProject,
  updateProject,
  deleteProject,
} from "../projectsApi";
import * as client from "../client";
import { createEmptyCircuitDocument } from "../../utils/circuitAdapter";

describe("projectsApi", () => {
  const dummyCircuit = createEmptyCircuitDocument();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("createProject calls POST /api/v1/projects with exact backend schema", async () => {
    const apiFetchSpy = vi.spyOn(client, "apiFetch").mockResolvedValue({
      id: "p1",
      workspace_id: "w1",
      name: "New Project",
      description: "Desc",
      current_revision: 1,
      circuit: dummyCircuit,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    const payload = {
      name: "New Project",
      description: "Desc",
      circuit: dummyCircuit,
    };

    const res = await createProject(payload);

    expect(apiFetchSpy).toHaveBeenCalledWith("/api/v1/projects", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    expect(res.id).toBe("p1");
    expect(res.current_revision).toBe(1);
    expect(res.circuit).toEqual(dummyCircuit);
  });

  it("createProject appends workspace_id query param when supplied", async () => {
    const apiFetchSpy = vi.spyOn(client, "apiFetch").mockResolvedValue({
      id: "p1",
      workspace_id: "w_custom",
      name: "New Project",
      description: null,
      current_revision: 1,
      circuit: dummyCircuit,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    await createProject({ name: "New Project", circuit: dummyCircuit }, "w_custom");

    expect(apiFetchSpy).toHaveBeenCalledWith("/api/v1/projects?workspace_id=w_custom", {
      method: "POST",
      body: expect.any(String),
    });
  });

  it("listProjects calls GET /api/v1/projects", async () => {
    const apiFetchSpy = vi.spyOn(client, "apiFetch").mockResolvedValue([
      {
        id: "p1",
        workspace_id: "w1",
        name: "Proj 1",
        description: null,
        current_revision: 2,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-02T00:00:00Z",
      },
    ]);

    const res = await listProjects();
    expect(apiFetchSpy).toHaveBeenCalledWith("/api/v1/projects", {
      method: "GET",
    });
    expect(res).toHaveLength(1);
    expect(res[0].current_revision).toBe(2);
  });

  it("listProjects appends workspace_id query param when supplied", async () => {
    const apiFetchSpy = vi.spyOn(client, "apiFetch").mockResolvedValue([]);

    await listProjects("w_abc");
    expect(apiFetchSpy).toHaveBeenCalledWith("/api/v1/projects?workspace_id=w_abc", {
      method: "GET",
    });
  });

  it("getProject calls GET /api/v1/projects/{id}", async () => {
    const apiFetchSpy = vi.spyOn(client, "apiFetch").mockResolvedValue({
      id: "proj_999",
      workspace_id: "w1",
      name: "Fetched Project",
      description: null,
      current_revision: 3,
      circuit: dummyCircuit,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-03T00:00:00Z",
    });

    const res = await getProject("proj_999");
    expect(apiFetchSpy).toHaveBeenCalledWith("/api/v1/projects/proj_999", {
      method: "GET",
    });
    expect(res.id).toBe("proj_999");
    expect(res.current_revision).toBe(3);
    expect(res.circuit).toBeDefined();
  });

  it("updateProject calls PUT /api/v1/projects/{id} with circuit and expected_revision", async () => {
    const apiFetchSpy = vi.spyOn(client, "apiFetch").mockResolvedValue({
      id: "proj_999",
      workspace_id: "w1",
      name: "Updated Name",
      description: "Updated Desc",
      current_revision: 4,
      circuit: dummyCircuit,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-04T00:00:00Z",
    });

    const payload = {
      name: "Updated Name",
      description: "Updated Desc",
      circuit: dummyCircuit,
      expected_revision: 3,
    };

    const res = await updateProject("proj_999", payload);
    expect(apiFetchSpy).toHaveBeenCalledWith("/api/v1/projects/proj_999", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    expect(res.current_revision).toBe(4);
  });

  it("deleteProject calls DELETE /api/v1/projects/{id}", async () => {
    const apiFetchSpy = vi.spyOn(client, "apiFetch").mockResolvedValue(undefined);

    await deleteProject("proj_delete");
    expect(apiFetchSpy).toHaveBeenCalledWith("/api/v1/projects/proj_delete", {
      method: "DELETE",
    });
  });
});
