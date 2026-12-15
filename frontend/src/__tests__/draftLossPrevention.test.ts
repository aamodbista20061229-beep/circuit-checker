import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  shouldArchiveBeforeReplacement,
  preserveDraftBeforeReplacement,
  saveActiveProject,
  loadActiveProject,
  listArchivedProjects,
  restoreArchivedProject,
} from "../utils/projectStorage";
import { openRemoteProject } from "../services/projectSyncService";
import * as projectsApi from "../api/projectsApi";
import { createEmptyCircuitDocument } from "../utils/circuitAdapter";
import type { ProjectDocument } from "../types/project";

describe("GAP-17-01 Regression: Draft Loss Prevention on Project Replacement", () => {
  const fallbackCircuit = createEmptyCircuitDocument();
  let fakeStore: Map<string, unknown>;

  beforeEach(() => {
    vi.restoreAllMocks();
    fakeStore = new Map<string, unknown>();

    const fakeDb = {
      transaction: () => ({
        objectStore: () => ({
          put: (val: unknown, key: string) => {
            fakeStore.set(key, val);
          },
          get: (key: string) => {
            const req = { result: fakeStore.get(key), onsuccess: null as any, onerror: null as any };
            setTimeout(() => {
              if (req.onsuccess) req.onsuccess({ target: req });
            }, 0);
            return req;
          },
          openCursor: () => {
            const req = { result: null as any, onsuccess: null as any, onerror: null as any };
            const keys = Array.from(fakeStore.keys());
            let idx = 0;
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
              if (req.onsuccess) req.onsuccess({ target: req });
            };
            setTimeout(advance, 0);
            return req;
          },
        }),
        oncomplete: null as any,
        onerror: null as any,
        onabort: null as any,
      }),
    };

    const mockOpenReq = {
      result: fakeDb,
      onsuccess: null as any,
      onerror: null as any,
      onupgradeneeded: null as any,
    };

    // Auto-complete transaction
    const origTx = fakeDb.transaction;
    fakeDb.transaction = () => {
      const tx = origTx();
      setTimeout(() => {
        if (tx.oncomplete) tx.oncomplete();
      }, 0);
      return tx;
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

  it("preserves an unsynced local guest draft before creating a new circuit", async () => {
    // 1. User has an active local-only draft with components
    const guestDraft: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "proj_guest_circuit",
        name: "My Precious Guest Circuit",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      circuit: {
        ...fallbackCircuit,
        components: [
          {
            id: "R1",
            type: "resistor",
            designator: "R1",
            parameters: { resistance: 1000 },
            terminals: [],
            visual: { position: { x: 100, y: 100 }, rotation: 0, label_visible: true },
          },
        ],
      },
      presentation: { groups: [] },
    };
    await saveActiveProject(guestDraft);

    // Verify draft is currently active
    const activeBefore = await loadActiveProject(fallbackCircuit);
    expect(activeBefore?.project.name).toBe("My Precious Guest Circuit");

    // 2. User clicks "New Circuit" -> simulate onNewProject workflow
    const activeDoc = (await loadActiveProject(fallbackCircuit))!;
    expect(shouldArchiveBeforeReplacement(activeDoc)).toBe(true);

    const archiveKey = await preserveDraftBeforeReplacement(activeDoc);
    expect(archiveKey).toBeTruthy();

    const emptyDoc: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "proj_empty",
        name: "Untitled Circuit",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      circuit: fallbackCircuit,
      presentation: { groups: [] },
    };
    await saveActiveProject(emptyDoc);

    // 3. Verify active_project is now the empty circuit
    const activeAfter = await loadActiveProject(fallbackCircuit);
    expect(activeAfter?.project.name).toBe("Untitled Circuit");

    // 4. Verify previous precious work is safely preserved in archives and can be restored
    const archives = await listArchivedProjects();
    expect(archives.some((a) => a.archiveKey === archiveKey)).toBe(true);

    const restored = await restoreArchivedProject(archiveKey!, fallbackCircuit);
    expect(restored).not.toBeNull();
    expect(restored?.project.name).toBe("My Precious Guest Circuit");
    expect(restored?.circuit.components).toHaveLength(1);
  });

  it("aborts project replacement if draft archival fails, ensuring active draft is not lost", async () => {
    const guestDraft: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "proj_safe",
        name: "Critical Circuit",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      circuit: {
        ...fallbackCircuit,
        components: [
          {
            id: "C1",
            type: "capacitor",
            designator: "C1",
            parameters: { capacitance: 1e-6, initial_voltage: 0 },
            terminals: [],
            visual: { position: { x: 50, y: 50 }, rotation: 0, label_visible: true },
          },
        ],
      },
      presentation: { groups: [] },
    };
    await saveActiveProject(guestDraft);

    // Mock openRemoteProject failure during archive
    vi.spyOn(projectsApi, "getProject").mockResolvedValue({
      id: "remote_dest",
      workspace_id: "ws_dest",
      name: "Remote Project",
      description: "",
      current_revision: 1,
      circuit: fallbackCircuit,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    });

    // Cause archive to reject
    const mockDbError = new Error("QuotaExceededError");
    (globalThis as any).window.indexedDB.open = () => {
      throw mockDbError;
    };

    // Attempting to open remote project must throw and NOT overwrite active project
    await expect(openRemoteProject("remote_dest", fallbackCircuit)).rejects.toThrow();

    // Reset indexedDB mock to read active_project
    (globalThis as any).window.indexedDB.open = () => ({
      result: {
        transaction: () => ({
          objectStore: () => ({
            get: (key: string) => {
              const req = { result: fakeStore.get(key), onsuccess: null as any, onerror: null as any };
              setTimeout(() => {
                if (req.onsuccess) req.onsuccess({ target: req });
              }, 0);
              return req;
            },
          }),
        }),
      },
      onsuccess: null as any,
    });
    // Wait slightly for fake db
    const active = fakeStore.get("active_project") as ProjectDocument;
    expect(active.project.name).toBe("Critical Circuit");
  });

  it("does not create an unnecessary archive when replacing an already safely synchronized project", async () => {
    const syncedDoc: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "proj_synced",
        name: "Synced Server Project",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      circuit: {
        ...fallbackCircuit,
        components: [
          {
            id: "R1",
            type: "resistor",
            designator: "R1",
            parameters: { resistance: 1000 },
            terminals: [],
            visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true },
          },
        ],
      },
      presentation: { groups: [] },
      sync: {
        backendProjectId: "remote_server_id",
        workspaceId: "ws_1",
        backendRevision: 4,
        lastSyncedAt: "2026-01-01T00:00:00.000Z",
        hasUnsyncedWork: false, // Safely synchronized!
      },
    };
    await saveActiveProject(syncedDoc);

    const shouldArchive = shouldArchiveBeforeReplacement(syncedDoc, "other_remote_id");
    expect(shouldArchive).toBe(false);

    const archiveKey = await preserveDraftBeforeReplacement(syncedDoc, "other_remote_id");
    expect(archiveKey).toBeNull();

    // No archive was created
    const archives = await listArchivedProjects();
    expect(archives).toHaveLength(0);
  });
});
