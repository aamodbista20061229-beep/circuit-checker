import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  saveActiveProject,
  loadActiveProject,
  shouldArchiveBeforeReplacement,
  preserveDraftBeforeReplacement,
  listArchivedProjects,
  restoreArchivedProject,
} from "../utils/projectStorage";
import { extractAndScrubInvitationToken } from "../auth/invitationHandler";
import { createEmptyCircuitDocument } from "../utils/circuitAdapter";
import type { ProjectDocument } from "../types/project";

describe("Manual Acceptance Checks: Scenarios 1, 2, and 7", () => {
  const fallbackCircuit = createEmptyCircuitDocument();
  let fakeStore: Map<string, unknown>;

  beforeEach(() => {
    vi.restoreAllMocks();
    fakeStore = new Map<string, unknown>();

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

  it("Scenario 1: Guest draft is edited, dashboard is opened, and draft is preserved intact", async () => {
    // 1. User starts as guest and edits circuit (adds R1 and V1)
    const guestDraft: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "draft_project_1",
        name: "My Unsaved Guest Circuit",
        createdAt: "2026-12-14T20:00:00.000Z",
        updatedAt: "2026-12-14T20:05:00.000Z",
      },
      circuit: {
        ...fallbackCircuit,
        components: [
          {
            id: "R1",
            type: "resistor",
            designator: "R1",
            parameters: { resistance: 2200 },
            terminals: [],
            visual: { position: { x: 120, y: 140 }, rotation: 90, label_visible: true },
          },
          {
            id: "V1",
            type: "dc_voltage_source",
            designator: "V1",
            parameters: { voltage: 12 },
            terminals: [],
            visual: { position: { x: 40, y: 140 }, rotation: 0, label_visible: true },
          },
        ],
      },
      presentation: { groups: [] },
    };

    // User edits are saved to active_project storage
    await saveActiveProject(guestDraft);

    // 2. User opens Dashboard (App unmounts editor or switches route to /#dashboard)
    // The active document remains securely in active_project without being purged or overwritten.
    const storedActive = await loadActiveProject(fallbackCircuit);
    expect(storedActive).not.toBeNull();
    expect(storedActive!.project.name).toBe("My Unsaved Guest Circuit");
    expect(storedActive!.circuit.components).toHaveLength(2);
    expect(storedActive!.circuit.components[0].parameters).toEqual({ resistance: 2200 });

    // 3. User navigates back to Editor (/#editor)
    // loadActiveProject retrieves the exact draft with components and visual positions intact
    const restoredEditorDoc = await loadActiveProject(fallbackCircuit);
    expect(restoredEditorDoc).not.toBeNull();
    expect(restoredEditorDoc!.project.id).toBe("draft_project_1");
    expect(restoredEditorDoc!.circuit.components[0].designator).toBe("R1");
    expect(restoredEditorDoc!.circuit.components[1].designator).toBe("V1");
    expect(restoredEditorDoc!.circuit.components[0].visual?.position).toEqual({ x: 120, y: 140 });
  });

  it("Scenario 2: Creating a new project archives previous unsynced draft so it remains recoverable", async () => {
    // 1. Existing draft with valuable circuit work
    const existingDraft: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "precious_draft_2",
        name: "Valuable Research Circuit",
        createdAt: "2026-12-14T21:00:00.000Z",
        updatedAt: "2026-12-14T21:15:00.000Z",
      },
      circuit: {
        ...fallbackCircuit,
        components: [
          {
            id: "C1",
            type: "capacitor",
            designator: "C1",
            parameters: { capacitance: 10e-6, initial_voltage: 0 },
            terminals: [],
            visual: { position: { x: 200, y: 100 }, rotation: 0, label_visible: true },
          },
        ],
      },
      presentation: { groups: [] },
    };
    await saveActiveProject(existingDraft);

    // 2. User clicks "New Circuit" -> triggers preserveDraftBeforeReplacement
    const shouldArchive = shouldArchiveBeforeReplacement(existingDraft);
    expect(shouldArchive).toBe(true);

    const archiveKey = await preserveDraftBeforeReplacement(existingDraft);
    expect(archiveKey).toBeTruthy();
    expect(archiveKey).toMatch(/^archived_precious_draft_2_/);

    // 3. New empty project replaces active_project
    const newDoc: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "new_clean_project",
        name: "Untitled Circuit",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      circuit: fallbackCircuit,
      presentation: { groups: [] },
    };
    await saveActiveProject(newDoc);

    // Active project is now the new circuit
    const currentActive = await loadActiveProject(fallbackCircuit);
    expect(currentActive).not.toBeNull();
    expect(currentActive!.project.name).toBe("Untitled Circuit");
    expect(currentActive!.circuit.components).toHaveLength(0);

    // 4. Verify previous draft was NOT destroyed and is fully recoverable from archive
    const archives = await listArchivedProjects();
    expect(archives).toHaveLength(1);
    expect(archives[0].archiveKey).toBe(archiveKey);
    expect(archives[0].name).toBe("Valuable Research Circuit");
    expect(archives[0].hasUnsyncedWork).toBe(true);

    // Restore archived project
    const restored = await restoreArchivedProject(archiveKey!, fallbackCircuit);
    expect(restored).not.toBeNull();
    expect(restored!.project.name).toBe("Valuable Research Circuit");
    expect(restored!.circuit.components).toHaveLength(1);
    expect(restored!.circuit.components[0].designator).toBe("C1");
  });

  it("Scenario 7: Deep-link invitation token is extracted and scrubbed from URL immediately", () => {
    // Simulate window.location with deep-link hash
    const fakeToken = "sec_inv_9876543210fedcba";
    delete (window as any).location;
    window.location = {
      hash: `#invite=${fakeToken}`,
      pathname: "/",
      search: "",
    } as any;

    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    // Call extractAndScrubInvitationToken
    const extracted = extractAndScrubInvitationToken();

    // 1. Extracted token matches exactly
    expect(extracted).toBe(fakeToken);

    // 2. Token is scrubbed from browser URL via replaceState
    expect(replaceStateSpy).toHaveBeenCalledWith(null, "", "/");

    // 3. Subsequent calls find no residual token
    window.location.hash = "";
    expect(extractAndScrubInvitationToken()).toBeNull();
  });
});
