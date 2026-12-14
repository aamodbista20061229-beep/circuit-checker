import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { setApiBaseUrl } from "../simulationApi";
import { registerTokenProvider } from "../client";
import { createGuestSession } from "../sessionsApi";
import {
  createProject,
  getProject,
  updateProject,
  listProjects,
  deleteProject,
} from "../projectsApi";
import { createEmptyCircuitDocument } from "../../utils/circuitAdapter";
import type { CircuitDocument } from "../../types/circuit";

describe("Projects API Integration (Real Backend)", () => {
  const backendUrl = "http://backend:8000";
  let backendAvailable = false;
  let sessionToken: string | null = null;
  let createdProjectId: string | null = null;

  const validCircuit: CircuitDocument = {
    ...createEmptyCircuitDocument(),
    circuit_id: "int_test_circuit",
    components: [
      {
        id: "V1",
        type: "dc_voltage_source",
        designator: "V1",
        parameters: { voltage: 12.0 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true },
      },
      {
        id: "R1",
        type: "resistor",
        designator: "R1",
        parameters: { resistance: 1000.0 },
        terminals: [
          { id: "1", name: "1", order: 0 },
          { id: "2", name: "2", order: 1 },
        ],
        visual: { position: { x: 100, y: 0 }, rotation: 0, label_visible: true },
      },
      {
        id: "GND1",
        type: "ground",
        designator: "GND1",
        parameters: {},
        terminals: [{ id: "g", name: "gnd", order: 0 }],
        visual: { position: { x: 0, y: 100 }, rotation: 0, label_visible: true },
      },
    ],
    junctions: [{ id: "j0", position: { x: 50, y: 50 } }],
    connections: [
      {
        id: "w1",
        source: { kind: "terminal", component_id: "V1", terminal_id: "1" },
        target: { kind: "terminal", component_id: "R1", terminal_id: "1" },
        waypoints: [],
      },
      {
        id: "w2",
        source: { kind: "terminal", component_id: "R1", terminal_id: "2" },
        target: { kind: "junction", junction_id: "j0" },
        waypoints: [],
      },
      {
        id: "w3",
        source: { kind: "terminal", component_id: "V1", terminal_id: "2" },
        target: { kind: "junction", junction_id: "j0" },
        waypoints: [],
      },
      {
        id: "w4",
        source: { kind: "terminal", component_id: "GND1", terminal_id: "g" },
        target: { kind: "junction", junction_id: "j0" },
        waypoints: [],
      },
    ],
  };

  beforeAll(async () => {
    try {
      const res = await fetch(`${backendUrl}/health`);
      if (res.ok) {
        backendAvailable = true;
        setApiBaseUrl(backendUrl);

        // Create guest session to obtain valid session token
        const guest = await createGuestSession("integration-test-user");
        sessionToken = guest.session_token;
        registerTokenProvider(() => sessionToken);
      }
    } catch {
      backendAvailable = false;
    }
  });

  afterAll(async () => {
    if (backendAvailable && createdProjectId) {
      try {
        await deleteProject(createdProjectId);
      } catch {
        // cleanup ignore
      }
    }
    setApiBaseUrl("");
  });

  it("exercises full project CRUD workflow with backend schema agreement", async () => {
    if (!backendAvailable) {
      console.warn("Backend not available at", backendUrl, "- skipping integration test");
      return;
    }

    // 1. Create Project
    const createPayload = {
      name: "Integration Test Project",
      description: "Testing API schema alignment",
      circuit: validCircuit,
    };

    const created = await createProject(createPayload);
    expect(created.id).toBeDefined();
    expect(created.workspace_id).toBeDefined();
    expect(created.name).toBe("Integration Test Project");
    expect(created.current_revision).toBe(1);
    expect(created.circuit.components).toHaveLength(3);
    createdProjectId = created.id;

    // 2. List Projects
    const list = await listProjects();
    const found = list.find((p) => p.id === created.id);
    expect(found).toBeDefined();
    expect(found?.current_revision).toBe(1);

    // 3. Get Project
    const fetched = await getProject(created.id);
    expect(fetched.id).toBe(created.id);
    expect(fetched.current_revision).toBe(1);
    expect(fetched.circuit.components).toHaveLength(3);

    // 4. Update Project (Revision increment)
    const updated = await updateProject(created.id, {
      name: "Integration Test Project Updated",
      circuit: validCircuit,
      expected_revision: 1,
    });
    expect(updated.name).toBe("Integration Test Project Updated");
    expect(updated.current_revision).toBe(2);

    // 5. Revision Conflict detection (409)
    await expect(
      updateProject(created.id, {
        name: "Conflicting Update",
        circuit: validCircuit,
        expected_revision: 1, // Stale revision
      })
    ).rejects.toThrow();

    // 6. Delete Project
    await deleteProject(created.id);
    createdProjectId = null;

    // 7. Verify deletion
    await expect(getProject(created.id)).rejects.toThrow();
  });
});
