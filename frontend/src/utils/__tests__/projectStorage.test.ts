import { describe, expect, it } from "vitest";
import { normalizeProjectDocument } from "../projectStorage";
import { createEmptyCircuitDocument } from "../circuitAdapter";
import type { CircuitDocument } from "../../types/circuit";
import type { ProjectDocument } from "../../types/project";

describe("projectStorage - normalizeProjectDocument", () => {
  const fallback = createEmptyCircuitDocument();

  it("handles null or undefined input by returning an empty ProjectDocument", () => {
    const result = normalizeProjectDocument(null, fallback);
    expect(result.schema_version).toBe("1.0");
    expect(result.circuit).toEqual(fallback);
    expect(result.presentation.groups).toEqual([]);
    expect(result.project.name).toBe("Untitled Circuit");
  });

  it("migrates a legacy raw CircuitDocument cleanly into a ProjectDocument", () => {
    const legacyDoc: CircuitDocument = {
      schema_version: "1.0",
      circuit_id: "legacy_circuit_123",
      metadata: { name: "Legacy Circuit", description: null },
      components: [
        {
          id: "r1",
          type: "resistor",
          designator: "R1",
          parameters: { resistance: 1000 },
          terminals: [
            { id: "t1", name: "1", order: 0 },
            { id: "t2", name: "2", order: 1 },
          ],
          visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true },
        },
      ],
      connections: [],
      junctions: [],
      analysis: {
        mode: "dc",
        ac_frequency_hz: null,
        t_stop_s: null,
        t_step_s: null,
      },
    };

    const project = normalizeProjectDocument(legacyDoc, fallback);
    expect(project.schema_version).toBe("1.0");
    expect(project.circuit.circuit_id).toBe("legacy_circuit_123");
    expect(project.circuit.components).toHaveLength(1);
    expect(project.presentation.groups).toEqual([]);
    expect(project.project.id).toBe("legacy_circuit_123");
  });

  it("normalizes and preserves existing ProjectDocument and valid groups", () => {
    const validProject: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "proj_abc",
        name: "My Filter Circuit",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
        description: "Test filter",
      },
      circuit: fallback,
      presentation: {
        groups: [
          {
            id: "group_1",
            name: "Lowpass Stage",
            memberIds: ["r1", "c1", "w1"],
          },
        ],
      },
    };

    const result = normalizeProjectDocument(validProject, fallback);
    expect(result.project.id).toBe("proj_abc");
    expect(result.project.name).toBe("My Filter Circuit");
    expect(result.presentation.groups).toHaveLength(1);
    expect(result.presentation.groups[0].name).toBe("Lowpass Stage");
    expect(result.presentation.groups[0].memberIds).toEqual(["r1", "c1", "w1"]);
  });

  it("filters out invalid or malformed groups in presentation metadata", () => {
    const raw = {
      schema_version: "1.0",
      project: { id: "p1", name: "Test" },
      circuit: fallback,
      presentation: {
        groups: [
          { id: "g1", name: "Valid Group", memberIds: ["r1"] },
          { id: 123, name: "Invalid ID", memberIds: [] },
          null,
          "invalid",
        ],
      },
    };

    const result = normalizeProjectDocument(raw, fallback);
    expect(result.presentation.groups).toHaveLength(1);
    expect(result.presentation.groups[0].id).toBe("g1");
  });
});
