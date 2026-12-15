import { describe, expect, it, beforeEach } from "vitest";
import {
  normalizeProjectDocument,
  archiveCurrentProject,
  listArchivedProjects,
  restoreArchivedProject,
  deleteArchivedProject,
  pruneArchivedProjects,
  shouldArchiveBeforeReplacement,
  preserveDraftBeforeReplacement,
} from "../projectStorage";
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

  it("preserves valid sync and archive metadata", () => {
    const validProject: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "proj_sync_test",
        name: "Synced Circuit",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
      },
      circuit: fallback,
      presentation: { groups: [] },
      sync: {
        backendProjectId: "remote_123",
        workspaceId: "ws_456",
        backendRevision: 3,
        effectiveRole: "editor",
        lastSyncedAt: "2026-01-02T00:00:00.000Z",
        hasUnsyncedWork: true,
      },
      archiveMetadata: {
        archiveKey: "archived_proj_sync_test_12345",
        originalProjectId: "proj_sync_test",
        name: "Synced Circuit",
        archivedAt: "2026-01-02T00:00:00.000Z",
        reason: "pre_remote_open",
        hasUnsyncedWork: true,
      },
    };

    const result = normalizeProjectDocument(validProject, fallback);
    expect(result.sync).toBeDefined();
    expect(result.sync?.backendProjectId).toBe("remote_123");
    expect(result.sync?.effectiveRole).toBe("editor");
    expect(result.sync?.hasUnsyncedWork).toBe(true);

    expect(result.archiveMetadata).toBeDefined();
    expect(result.archiveMetadata?.reason).toBe("pre_remote_open");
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

describe("projectStorage - IndexedDB archival operations", () => {
  const fallback = createEmptyCircuitDocument();
  let fakeStore: Map<string, unknown>;

  beforeEach(() => {
    fakeStore = new Map();

    // Mock indexedDB
    const fakeDb = {
      transaction: (_storeNames: unknown, mode: string) => {
        const tx = {
          mode,
          oncomplete: null as (() => void) | null,
          onerror: null as ((err: unknown) => void) | null,
          onabort: null as (() => void) | null,
          objectStore: () => ({
            put: (val: unknown, key: string) => {
              fakeStore.set(key, JSON.parse(JSON.stringify(val)));
              setTimeout(() => {
                if (tx.oncomplete) tx.oncomplete();
              }, 0);
            },
            get: (key: string) => {
              const req = {
                result: fakeStore.get(key),
                onsuccess: null as (() => void) | null,
                onerror: null as (() => void) | null,
              };
              setTimeout(() => {
                if (req.onsuccess) req.onsuccess();
              }, 0);
              return req;
            },
            delete: (key: string) => {
              fakeStore.delete(key);
              setTimeout(() => {
                if (tx.oncomplete) tx.oncomplete();
              }, 0);
            },
            openCursor: () => {
              const keys = Array.from(fakeStore.keys());
              let idx = 0;
              const req = {
                result: null as any,
                onsuccess: null as ((ev: any) => void) | null,
                onerror: null as (() => void) | null,
              };

              const advance = () => {
                if (idx < keys.length) {
                  const k = keys[idx++];
                  req.result = {
                    key: k,
                    value: fakeStore.get(k),
                    continue: () => advance(),
                  };
                } else {
                  req.result = null;
                }
                if (req.onsuccess) {
                  req.onsuccess({ target: req });
                }
              };

              setTimeout(advance, 0);
              return req;
            },
          }),
        };
        return tx;
      },
    };

    const mockOpenReq = {
      result: fakeDb,
      onsuccess: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onupgradeneeded: null as ((ev: any) => void) | null,
    };

    (globalThis as any).window = (globalThis as any).window || {};
    (globalThis as any).window.indexedDB = {
      open: () => {
        setTimeout(() => {
          if (mockOpenReq.onsuccess) mockOpenReq.onsuccess();
        }, 0);
        return mockOpenReq;
      },
    };
  });

  it("archives project and stores collision-resistant archive record", async () => {
    const doc: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "proj_local_1",
        name: "My Local Circuit",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      circuit: fallback,
      presentation: { groups: [] },
    };

    const archiveKey = await archiveCurrentProject(doc, "pre_remote_open");
    expect(archiveKey).toMatch(/^archived_proj_local_1_\d+_[a-zA-Z0-9]+$/);

    const stored = fakeStore.get(archiveKey) as ProjectDocument;
    expect(stored).toBeDefined();
    expect(stored.archiveMetadata?.reason).toBe("pre_remote_open");
    expect(stored.archiveMetadata?.hasUnsyncedWork).toBe(true);

    const archives = await listArchivedProjects();
    expect(archives).toHaveLength(1);
    expect(archives[0].archiveKey).toBe(archiveKey);
    expect(archives[0].hasUnsyncedWork).toBe(true);

    const restored = await restoreArchivedProject(archiveKey, fallback);
    expect(restored).not.toBeNull();
    expect(restored?.project.name).toBe("My Local Circuit");
  });

  it("prunes old archives but NEVER prunes archives with hasUnsyncedWork: true", async () => {
    // Add 5 synced archives and 2 unsynced archives
    for (let i = 0; i < 5; i++) {
      const syncedDoc: ProjectDocument = {
        schema_version: "1.0",
        project: { id: `proj_synced_${i}`, name: `Synced ${i}`, createdAt: "2026-01-01", updatedAt: "2026-01-01" },
        circuit: fallback,
        presentation: { groups: [] },
        sync: {
          backendProjectId: `b_${i}`,
          workspaceId: "w",
          backendRevision: 1,
          lastSyncedAt: "2026-01-01",
          hasUnsyncedWork: false,
        },
      };
      await archiveCurrentProject(syncedDoc, "user_manual");
    }

    const unsyncedDoc: ProjectDocument = {
      schema_version: "1.0",
      project: { id: "proj_unsynced", name: "Unsynced precious circuit", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
      circuit: fallback,
      presentation: { groups: [] },
      sync: {
        backendProjectId: "b_unsynced",
        workspaceId: "w",
        backendRevision: 1,
        lastSyncedAt: "2026-01-01",
        hasUnsyncedWork: true, // MUST NOT BE PRUNED
      },
    };
    const preciousKey = await archiveCurrentProject(unsyncedDoc, "conflict_backup");

    // Prune keeping max 2 prunable archives
    const deletedCount = await pruneArchivedProjects(2);
    expect(deletedCount).toBe(3); // 5 - 2 = 3 deleted

    // Verify the unsynced project is still intact
    const restoredPrecious = await restoreArchivedProject(preciousKey, fallback);
    expect(restoredPrecious).not.toBeNull();
    expect(restoredPrecious?.project.name).toBe("Unsynced precious circuit");
  });

  it("deleteArchivedProject deletes record from store", async () => {
    const doc: ProjectDocument = {
      schema_version: "1.0",
      project: { id: "p_del", name: "To Delete", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
      circuit: fallback,
      presentation: { groups: [] },
    };
    const key = await archiveCurrentProject(doc, "user_manual");
    const archivesBefore = await listArchivedProjects();
    expect(archivesBefore.some((a) => a.archiveKey === key)).toBe(true);
    await deleteArchivedProject(key);
    const archivesAfter = await listArchivedProjects();
    expect(archivesAfter.some((a) => a.archiveKey === key)).toBe(false);
  });

  describe("GAP-17-01: shouldArchiveBeforeReplacement and preserveDraftBeforeReplacement", () => {
    it("returns false for null or undefined document", () => {
      expect(shouldArchiveBeforeReplacement(null)).toBe(false);
      expect(shouldArchiveBeforeReplacement(undefined)).toBe(false);
    });

    it("returns false when destinationProjectId matches active doc backendProjectId", () => {
      const doc: ProjectDocument = {
        schema_version: "1.0",
        project: { id: "p1", name: "P1", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
        circuit: {
          ...fallback,
          components: [{ id: "r1", type: "resistor", designator: "R1", parameters: { resistance: 1000 }, terminals: [], visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true } }],
        },
        presentation: { groups: [] },
        sync: {
          backendProjectId: "remote_123",
          workspaceId: "ws_1",
          backendRevision: 1,
          lastSyncedAt: "2026-01-01",
          hasUnsyncedWork: true,
        },
      };
      // Same project being reopened: should not archive
      expect(shouldArchiveBeforeReplacement(doc, "remote_123")).toBe(false);
    });

    it("returns false when circuit canvas is completely empty (no components or connections)", () => {
      const emptyDoc: ProjectDocument = {
        schema_version: "1.0",
        project: { id: "p_empty", name: "Empty", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
        circuit: { ...fallback, components: [], connections: [] },
        presentation: { groups: [] },
      };
      expect(shouldArchiveBeforeReplacement(emptyDoc)).toBe(false);
    });

    it("returns false when project is already safely synchronized with backend (hasUnsyncedWork: false)", () => {
      const syncedDoc: ProjectDocument = {
        schema_version: "1.0",
        project: { id: "p_synced", name: "Synced", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
        circuit: {
          ...fallback,
          components: [{ id: "r1", type: "resistor", designator: "R1", parameters: { resistance: 1000 }, terminals: [], visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true } }],
        },
        presentation: { groups: [] },
        sync: {
          backendProjectId: "remote_abc",
          workspaceId: "ws_1",
          backendRevision: 5,
          lastSyncedAt: "2026-01-01",
          hasUnsyncedWork: false,
        },
      };
      expect(shouldArchiveBeforeReplacement(syncedDoc, "remote_xyz")).toBe(false);
    });

    it("returns true for unsynced local-only guest draft with components", () => {
      const guestDraft: ProjectDocument = {
        schema_version: "1.0",
        project: { id: "p_guest", name: "Guest Draft", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
        circuit: {
          ...fallback,
          components: [{ id: "c1", type: "capacitor", designator: "C1", parameters: { capacitance: 1e-6, initial_voltage: 0 }, terminals: [], visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true } }],
        },
        presentation: { groups: [] },
        // sync is undefined -> local-only draft
      };
      expect(shouldArchiveBeforeReplacement(guestDraft)).toBe(true);
      expect(shouldArchiveBeforeReplacement(guestDraft, "dest_remote_proj")).toBe(true);
    });

    it("returns true for project with sync metadata and hasUnsyncedWork: true", () => {
      const modifiedDoc: ProjectDocument = {
        schema_version: "1.0",
        project: { id: "p_mod", name: "Modified", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
        circuit: {
          ...fallback,
          components: [{ id: "r1", type: "resistor", designator: "R1", parameters: { resistance: 1000 }, terminals: [], visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true } }],
        },
        presentation: { groups: [] },
        sync: {
          backendProjectId: "remote_abc",
          workspaceId: "ws_1",
          backendRevision: 2,
          lastSyncedAt: "2026-01-01",
          hasUnsyncedWork: true,
        },
      };
      expect(shouldArchiveBeforeReplacement(modifiedDoc, "different_remote_proj")).toBe(true);
    });

    it("preserveDraftBeforeReplacement archives unsynced draft and returns archive key", async () => {
      const guestDraft: ProjectDocument = {
        schema_version: "1.0",
        project: { id: "p_precious", name: "Precious Work", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
        circuit: {
          ...fallback,
          components: [{ id: "v1", type: "dc_voltage_source", designator: "V1", parameters: { voltage: 5 }, terminals: [], visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true } }],
        },
        presentation: { groups: [] },
      };

      const key = await preserveDraftBeforeReplacement(guestDraft);
      expect(key).not.toBeNull();
      expect(key).toMatch(/^archived_p_precious_/);

      // Verify it was persisted to IndexedDB store
      const stored = fakeStore.get(key!) as ProjectDocument;
      expect(stored).toBeDefined();
      expect(stored.project.name).toBe("Precious Work");
    });

    it("preserveDraftBeforeReplacement returns null and does not archive safely synced document", async () => {
      const syncedDoc: ProjectDocument = {
        schema_version: "1.0",
        project: { id: "p_synced", name: "Synced", createdAt: "2026-01-01", updatedAt: "2026-01-01" },
        circuit: {
          ...fallback,
          components: [{ id: "r1", type: "resistor", designator: "R1", parameters: { resistance: 1000 }, terminals: [], visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true } }],
        },
        presentation: { groups: [] },
        sync: {
          backendProjectId: "remote_abc",
          workspaceId: "ws_1",
          backendRevision: 2,
          lastSyncedAt: "2026-01-01",
          hasUnsyncedWork: false,
        },
      };

      const key = await preserveDraftBeforeReplacement(syncedDoc, "remote_xyz");
      expect(key).toBeNull();
    });
  });
});
