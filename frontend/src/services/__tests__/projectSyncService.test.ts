import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  projectResponseToDocument,
  publishProject,
  saveRevision,
  resolveConflictFork,
  resolveConflictLoadRemote,
  resolveConflictReplaceRemote,
  openRemoteProject,
  MalformedProjectResponseError,
} from "../projectSyncService";
import * as projectsApi from "../../api/projectsApi";
import * as projectStorage from "../../utils/projectStorage";
import { ApiClientError } from "../../api/client";
import { createEmptyCircuitDocument } from "../../utils/circuitAdapter";
import type { ProjectDocument } from "../../types/project";

describe("projectSyncService", () => {
  const fallbackCircuit = createEmptyCircuitDocument();
  let baseDoc: ProjectDocument;

  beforeEach(() => {
    vi.restoreAllMocks();
    baseDoc = {
      schema_version: "1.0",
      project: {
        id: "proj_local",
        name: "Local Test",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      circuit: {
        ...fallbackCircuit,
        components: [
          {
            id: "r1",
            type: "resistor",
            designator: "R1",
            parameters: { resistance: 100 },
            terminals: [],
            visual: { position: { x: 0, y: 0 }, rotation: 0, label_visible: true },
          },
        ],
      },
      presentation: { groups: [] },
    };

    vi.spyOn(projectStorage, "saveActiveProject").mockResolvedValue(undefined);
    vi.spyOn(projectStorage, "archiveCurrentProject").mockResolvedValue("archived_key_123");
    vi.spyOn(projectStorage, "loadActiveProject").mockResolvedValue(baseDoc);
  });

  describe("projectResponseToDocument and parsing validation", () => {
    it("correctly maps valid backend response to ProjectDocument", () => {
      const res: projectsApi.ProjectResponse = {
        id: "p_backend_1",
        workspace_id: "w_1",
        name: "Remote Project",
        description: "A test remote project",
        current_revision: 4,
        circuit: fallbackCircuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
      };

      const doc = projectResponseToDocument(res, {
        existingPresentation: { groups: [{ id: "g1", name: "G1", memberIds: [] }] },
        effectiveRole: "editor",
      });

      expect(doc.project.id).toBe("p_backend_1");
      expect(doc.project.name).toBe("Remote Project");
      expect(doc.project.description).toBe("A test remote project");
      expect(doc.circuit).toEqual(fallbackCircuit);
      expect(doc.sync?.backendProjectId).toBe("p_backend_1");
      expect(doc.sync?.workspaceId).toBe("w_1");
      expect(doc.sync?.backendRevision).toBe(4);
      expect(doc.sync?.effectiveRole).toBe("editor");
      expect(doc.presentation.groups).toHaveLength(1);
      expect(doc.presentation.groups[0].name).toBe("G1");
    });

    it("defaults presentation to empty groups when existing presentation is omitted", () => {
      const res: projectsApi.ProjectResponse = {
        id: "p_backend_1",
        workspace_id: "w_1",
        name: "Remote Project",
        description: null,
        current_revision: 1,
        circuit: fallbackCircuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      };

      const doc = projectResponseToDocument(res);
      expect(doc.presentation).toEqual({ groups: [] });
    });

    it("throws MalformedProjectResponseError when id is missing or invalid", () => {
      const invalidRes = {
        id: "",
        workspace_id: "w_1",
        name: "Test",
        current_revision: 1,
        circuit: fallbackCircuit,
        created_at: "2026-01-01",
        updated_at: "2026-01-01",
      } as any;

      expect(() => projectResponseToDocument(invalidRes)).toThrow(MalformedProjectResponseError);
    });

    it("throws MalformedProjectResponseError when workspace_id is missing or invalid", () => {
      const invalidRes = {
        id: "p1",
        workspace_id: "",
        name: "Test",
        current_revision: 1,
        circuit: fallbackCircuit,
        created_at: "2026-01-01",
        updated_at: "2026-01-01",
      } as any;

      expect(() => projectResponseToDocument(invalidRes)).toThrow(MalformedProjectResponseError);
    });

    it("throws MalformedProjectResponseError when current_revision is invalid", () => {
      const invalidRes = {
        id: "p1",
        workspace_id: "w1",
        name: "Test",
        current_revision: 0,
        circuit: fallbackCircuit,
        created_at: "2026-01-01",
        updated_at: "2026-01-01",
      } as any;

      expect(() => projectResponseToDocument(invalidRes)).toThrow(MalformedProjectResponseError);
    });

    it("throws MalformedProjectResponseError when circuit is missing or invalid", () => {
      const invalidRes = {
        id: "p1",
        workspace_id: "w1",
        name: "Test",
        current_revision: 1,
        circuit: null,
        created_at: "2026-01-01",
        updated_at: "2026-01-01",
      } as any;

      expect(() => projectResponseToDocument(invalidRes)).toThrow(MalformedProjectResponseError);
    });
  });

  describe("publishProject", () => {
    it("creates project on backend with correct schema and updates local document", async () => {
      const createSpy = vi.spyOn(projectsApi, "createProject").mockResolvedValue({
        id: "new_remote_id",
        workspace_id: "ws_default",
        name: "Local Test",
        description: null,
        current_revision: 1,
        circuit: baseDoc.circuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      });

      const published = await publishProject(baseDoc, "ws_default");

      expect(createSpy).toHaveBeenCalledWith(
        {
          name: "Local Test",
          description: undefined,
          circuit: baseDoc.circuit,
        },
        "ws_default"
      );
      expect(published.sync).toBeDefined();
      expect(published.sync?.backendProjectId).toBe("new_remote_id");
      expect(published.sync?.workspaceId).toBe("ws_default");
      expect(published.sync?.backendRevision).toBe(1);
      expect(published.sync?.effectiveRole).toBe("owner");
      expect(published.sync?.hasUnsyncedWork).toBe(false);
      expect(projectStorage.saveActiveProject).toHaveBeenCalledWith(published);
    });
  });

  describe("saveRevision and conflict handling", () => {
    it("handles local-only project without calling backend", async () => {
      const updateSpy = vi.spyOn(projectsApi, "updateProject");
      const result = await saveRevision(baseDoc);

      expect(updateSpy).not.toHaveBeenCalled();
      expect(result.status).toBe("saved");
      expect(result.updatedDoc?.sync).toBeUndefined();
      expect(projectStorage.saveActiveProject).toHaveBeenCalled();
    });

    it("saves update successfully when revision matches", async () => {
      const syncedDoc: ProjectDocument = {
        ...baseDoc,
        sync: {
          backendProjectId: "p_123",
          workspaceId: "w_123",
          backendRevision: 2,
          effectiveRole: "editor",
          lastSyncedAt: "2026-01-01",
          hasUnsyncedWork: true,
        },
      };

      const updateSpy = vi.spyOn(projectsApi, "updateProject").mockResolvedValue({
        id: "p_123",
        workspace_id: "w_123",
        name: "Local Test",
        description: null,
        current_revision: 3,
        circuit: syncedDoc.circuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
      });

      const result = await saveRevision(syncedDoc);

      expect(updateSpy).toHaveBeenCalledWith("p_123", {
        name: "Local Test",
        description: undefined,
        circuit: syncedDoc.circuit,
        expected_revision: 2,
        op_id: expect.any(String),
        client_id: expect.any(String),
      });
      expect(result.status).toBe("saved");
      expect(result.updatedDoc?.sync?.backendRevision).toBe(3);
      expect(result.updatedDoc?.sync?.hasUnsyncedWork).toBe(false);
    });

    it("catches 409 conflict, archives local changes, and returns conflict details", async () => {
      const syncedDoc: ProjectDocument = {
        ...baseDoc,
        sync: {
          backendProjectId: "p_123",
          workspaceId: "w_123",
          backendRevision: 2,
          effectiveRole: "editor",
          lastSyncedAt: "2026-01-01",
          hasUnsyncedWork: true,
        },
      };

      vi.spyOn(projectsApi, "updateProject").mockRejectedValue(
        new ApiClientError({
          message: "Revision conflict",
          statusCode: 409,
          code: "REVISION_CONFLICT",
        })
      );

      vi.spyOn(projectsApi, "getProject").mockResolvedValue({
        id: "p_123",
        workspace_id: "w_123",
        name: "Remote Project",
        description: null,
        current_revision: 5,
        circuit: fallbackCircuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
      });

      const result = await saveRevision(syncedDoc);

      expect(result.status).toBe("conflict");
      expect(projectStorage.archiveCurrentProject).toHaveBeenCalledWith(syncedDoc, "conflict_backup");
      expect(result.conflictDetails).toBeDefined();
      expect(result.conflictDetails?.remoteRevision).toBe(5);
      expect(result.conflictDetails?.archiveKey).toBe("archived_key_123");
    });
  });

  describe("resolveConflictReplaceRemote", () => {
    it("pre-flights latest revision and updates", async () => {
      const syncedDoc: ProjectDocument = {
        ...baseDoc,
        sync: {
          backendProjectId: "p_123",
          workspaceId: "w_123",
          backendRevision: 2,
          effectiveRole: "editor",
          lastSyncedAt: "2026-01-01",
        },
      };

      vi.spyOn(projectsApi, "getProject").mockResolvedValue({
        id: "p_123",
        workspace_id: "w_123",
        name: "Remote Updated",
        description: null,
        current_revision: 4,
        circuit: fallbackCircuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
      });

      const updateSpy = vi.spyOn(projectsApi, "updateProject").mockResolvedValue({
        id: "p_123",
        workspace_id: "w_123",
        name: "Local Test",
        description: null,
        current_revision: 5,
        circuit: syncedDoc.circuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
      });

      const resolved = await resolveConflictReplaceRemote(syncedDoc);

      expect(updateSpy).toHaveBeenCalledWith("p_123", {
        name: "Local Test",
        description: undefined,
        circuit: syncedDoc.circuit,
        expected_revision: 4,
      });
      expect(resolved.sync?.backendRevision).toBe(5);
    });
  });

  describe("resolveConflictFork and resolveConflictLoadRemote", () => {
    it("resolveConflictFork publishes a fresh copy of the project", async () => {
      vi.spyOn(projectsApi, "createProject").mockResolvedValue({
        id: "forked_remote_id",
        workspace_id: "ws_default",
        name: "Local Test (Copy)",
        description: null,
        current_revision: 1,
        circuit: baseDoc.circuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      });

      const forked = await resolveConflictFork(baseDoc);
      expect(forked.project.name).toBe("Local Test (Copy)");
      expect(forked.sync?.backendProjectId).toBe("forked_remote_id");
    });

    it("resolveConflictLoadRemote saves the remote doc as active", async () => {
      const remoteDoc: ProjectDocument = {
        ...baseDoc,
        project: { ...baseDoc.project, name: "Remote Authoritative" },
      };

      const loaded = await resolveConflictLoadRemote(remoteDoc);
      expect(loaded.project.name).toBe("Remote Authoritative");
      expect(projectStorage.saveActiveProject).toHaveBeenCalledWith(remoteDoc);
    });
  });

  describe("openRemoteProject", () => {
    it("archives active project and aborts if archival fails", async () => {
      vi.spyOn(projectStorage, "archiveCurrentProject").mockRejectedValue(
        new Error("Storage disk full")
      );

      await expect(openRemoteProject("remote_proj_id", fallbackCircuit)).rejects.toThrow(
        /Failed to safely archive active project/
      );

      // Active project must NOT have been overwritten
      expect(projectStorage.saveActiveProject).not.toHaveBeenCalled();
    });

    it("archives active project, fetches remote project and saves as active", async () => {
      vi.spyOn(projectsApi, "getProject").mockResolvedValue({
        id: "remote_proj_id",
        workspace_id: "ws_remote",
        name: "Remote Project",
        description: "Opened project",
        current_revision: 2,
        circuit: fallbackCircuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
      });

      const loaded = await openRemoteProject("remote_proj_id", fallbackCircuit);

      expect(projectStorage.archiveCurrentProject).toHaveBeenCalledWith(baseDoc, "pre_remote_open");
      expect(loaded.project.id).toBe("remote_proj_id");
      expect(loaded.sync?.backendRevision).toBe(2);
      expect(projectStorage.saveActiveProject).toHaveBeenCalledWith(loaded);
    });

    it("does NOT archive active project if it is already safely synchronized with backend", async () => {
      const syncedActiveDoc: ProjectDocument = {
        ...baseDoc,
        sync: {
          backendProjectId: "previously_opened_remote",
          workspaceId: "ws_prev",
          backendRevision: 3,
          lastSyncedAt: "2026-01-01T00:00:00.000Z",
          hasUnsyncedWork: false,
        },
      };
      vi.spyOn(projectStorage, "loadActiveProject").mockResolvedValue(syncedActiveDoc);
      vi.spyOn(projectsApi, "getProject").mockResolvedValue({
        id: "new_remote_id",
        workspace_id: "ws_new",
        name: "New Remote",
        description: "Opened",
        current_revision: 1,
        circuit: fallbackCircuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      });

      await openRemoteProject("new_remote_id", fallbackCircuit);

      // Should not archive safely synced document unnecessarily
      expect(projectStorage.archiveCurrentProject).not.toHaveBeenCalled();
      expect(projectStorage.saveActiveProject).toHaveBeenCalled();
    });

    it("does NOT archive active project when reopening the same project", async () => {
      const sameActiveDoc: ProjectDocument = {
        ...baseDoc,
        sync: {
          backendProjectId: "same_remote_id",
          workspaceId: "ws_same",
          backendRevision: 1,
          lastSyncedAt: "2026-01-01T00:00:00.000Z",
          hasUnsyncedWork: true,
        },
      };
      vi.spyOn(projectStorage, "loadActiveProject").mockResolvedValue(sameActiveDoc);
      vi.spyOn(projectsApi, "getProject").mockResolvedValue({
        id: "same_remote_id",
        workspace_id: "ws_same",
        name: "Same Remote",
        description: "Refreshed",
        current_revision: 2,
        circuit: fallbackCircuit,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
      });

      await openRemoteProject("same_remote_id", fallbackCircuit);

      // Reopening same project does not archive
      expect(projectStorage.archiveCurrentProject).not.toHaveBeenCalled();
    });
  });
});
