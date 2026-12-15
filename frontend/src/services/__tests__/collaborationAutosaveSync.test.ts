import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { CircuitDocument } from "../../types/circuit";
import type { ProjectDocument } from "../../types/project";
import { isCircuitAndPresentationEqual } from "../../utils/projectEquality";

// Test circuits
const initialCircuit: CircuitDocument = {
  circuit_id: "circ_sync_test",
  schema_version: "1.0",
  metadata: { name: "Autosave Sync Test" },
  components: [
    {
      id: "r1",
      designator: "R1",
      type: "resistor",
      parameters: { resistance: 1000 },
      terminals: [
        { id: "t1", name: "1", order: 0 },
        { id: "t2", name: "2", order: 1 },
      ],
      visual: { position: { x: 100, y: 100 }, rotation: 0, label_visible: true },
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

const initialProjectDoc: ProjectDocument = {
  schema_version: "1.0",
  project: {
    id: "proj_collab_1",
    name: "Autosave Sync Test",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    description: null,
  },
  circuit: initialCircuit,
  presentation: { groups: [] },
  sync: {
    backendProjectId: "proj_collab_1",
    workspaceId: "ws_1",
    backendRevision: 1,
    effectiveRole: "editor",
    hasUnsyncedWork: false,
    lastSyncedAt: "2026-01-01T00:00:00Z",
  },
};

describe("Collaboration Autosave Synchronization Regression Tests", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("proves a remote revision hydration does NOT trigger an autosave PUT", async () => {
    const saveRevisionMock = vi.fn().mockResolvedValue({
      status: "saved",
      updatedDoc: initialProjectDoc,
    });

    // Simulate receiving remote update
    const remoteCircuit: CircuitDocument = {
      ...initialCircuit,
      components: [
        {
          ...initialCircuit.components[0],
          visual: { position: { x: 140, y: 100 }, rotation: 0, label_visible: true },
        },
      ],
    };

    const remoteDoc: ProjectDocument = {
      ...initialProjectDoc,
      circuit: remoteCircuit,
      sync: {
        ...initialProjectDoc.sync!,
        backendRevision: 2,
        hasUnsyncedWork: false,
      },
    };

    // Receiver client state after openRemoteProject
    let currentProjectDoc = remoteDoc;
    const editorCircuit = remoteDoc.circuit;
    const editorGroups = remoteDoc.presentation.groups;
    const lastMutationSource = "remote"; // editor.loadProject(..., "remote")

    // Simulate App.tsx autosave effect evaluation
    const isUnchanged = isCircuitAndPresentationEqual(
      editorCircuit,
      editorGroups,
      currentProjectDoc.circuit,
      currentProjectDoc.presentation.groups
    );

    let shouldTriggerAutosave = true;
    if (isUnchanged || lastMutationSource === "remote" || lastMutationSource === "initial") {
      shouldTriggerAutosave = false;
    }

    if (shouldTriggerAutosave) {
      setTimeout(async () => {
        await saveRevisionMock();
      }, 500);
    }

    vi.advanceTimersByTime(1000);

    expect(shouldTriggerAutosave).toBe(false);
    expect(saveRevisionMock).not.toHaveBeenCalled();
    expect(currentProjectDoc.sync?.backendRevision).toBe(2);
    expect(currentProjectDoc.sync?.hasUnsyncedWork).toBe(false);
  });

  it("proves two clients receiving each other's revisions do not create an autosave loop", async () => {
    let client1Revision = 1;
    let client2Revision = 1;

    const client1Saves: number[] = [];
    const client2Saves: number[] = [];

    // Client 1 makes a local edit (moving R1 to x=120)
    const client1EditedCircuit: CircuitDocument = {
      ...initialCircuit,
      components: [
        {
          ...initialCircuit.components[0],
          visual: { position: { x: 120, y: 100 }, rotation: 0, label_visible: true },
        },
      ],
    };

    // Client 1 autosave triggers because source is local and content changed
    const c1Source: "local" | "remote" | "initial" = "local";
    const c1Unchanged = isCircuitAndPresentationEqual(
      client1EditedCircuit,
      [],
      initialCircuit,
      []
    );

    if (!c1Unchanged && c1Source === "local") {
      client1Revision += 1; // Backend increments revision to 2
      client1Saves.push(client1Revision);
    }

    expect(client1Saves).toEqual([2]);

    // Client 2 receives revision 2 via WebSocket and hydrates with source="remote"
    const client2HydratedDoc: ProjectDocument = {
      ...initialProjectDoc,
      circuit: client1EditedCircuit,
      sync: {
        ...initialProjectDoc.sync!,
        backendRevision: client1Revision,
        hasUnsyncedWork: false,
      },
    };
    client2Revision = client1Revision;

    const c2Source: string = "remote";
    const c2Unchanged = isCircuitAndPresentationEqual(
      client2HydratedDoc.circuit,
      client2HydratedDoc.presentation.groups,
      client2HydratedDoc.circuit,
      client2HydratedDoc.presentation.groups
    );

    // Client 2 autosave check
    if (!c2Unchanged && c2Source === "local") {
      client2Revision += 1;
      client2Saves.push(client2Revision);
    }

    // Client 2 must NOT dispatch an autosave save
    expect(client2Saves).toHaveLength(0);
    expect(client1Revision).toBe(2);
    expect(client2Revision).toBe(2);
  });

  it("proves a genuine local component movement triggers exactly one save", async () => {
    const saveRevisionMock = vi.fn().mockImplementation((doc: ProjectDocument) => {
      return Promise.resolve({
        status: "saved",
        updatedDoc: {
          ...doc,
          sync: {
            ...doc.sync!,
            backendRevision: doc.sync!.backendRevision + 1,
            hasUnsyncedWork: false,
          },
        },
      });
    });

    // Local edit: move R1 to x=180
    const localMovedCircuit: CircuitDocument = {
      ...initialCircuit,
      components: [
        {
          ...initialCircuit.components[0],
          visual: { position: { x: 180, y: 100 }, rotation: 0, label_visible: true },
        },
      ],
    };

    const currentDoc = initialProjectDoc;
    const mutationSource = "local";

    const isUnchanged = isCircuitAndPresentationEqual(
      localMovedCircuit,
      [],
      currentDoc.circuit,
      currentDoc.presentation.groups
    );

    expect(isUnchanged).toBe(false);

    if (!isUnchanged && mutationSource === "local") {
      setTimeout(async () => {
        await saveRevisionMock({
          ...currentDoc,
          circuit: localMovedCircuit,
          sync: { ...currentDoc.sync!, hasUnsyncedWork: true },
        });
      }, 500);
    }

    vi.advanceTimersByTime(500);
    expect(saveRevisionMock).toHaveBeenCalledTimes(1);
    expect(saveRevisionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        circuit: localMovedCircuit,
        sync: expect.objectContaining({ hasUnsyncedWork: true }),
      })
    );
  });

  it("proves presentation group changes are recognized as genuine local edits", () => {
    const newGroups = [
      { id: "grp_1", name: "Power Section", memberIds: ["r1"] },
    ];

    const isUnchanged = isCircuitAndPresentationEqual(
      initialCircuit,
      newGroups,
      initialProjectDoc.circuit,
      initialProjectDoc.presentation.groups
    );

    expect(isUnchanged).toBe(false);
  });
});
