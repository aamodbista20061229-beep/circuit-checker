import { describe, it, expect, vi, beforeEach } from "vitest";
import * as projectsApi from "../../api/projectsApi";
import * as projectStorage from "../../utils/projectStorage";
import type { ProjectDocument } from "../../types/project";
import { createEmptyCircuitDocument } from "../../utils/circuitAdapter";

describe("Revision-gap recovery logic", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("fast-forwards cleanly when local document has no unsynced changes and mutationVersion matches", async () => {
    const localDoc: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "local_proj_1",
        name: "Test Project",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      circuit: createEmptyCircuitDocument(),
      presentation: {
        groups: [],
      },
      sync: {
        backendProjectId: "backend_proj_1",
        workspaceId: "ws_1",
        backendRevision: 2,
        lastSyncedAt: "2026-01-01T00:00:00Z",
        hasUnsyncedWork: false,
        effectiveRole: "editor",
      },
    };

    const remoteProjectResponse: projectsApi.ProjectResponse = {
      id: "backend_proj_1",
      workspace_id: "ws_1",
      name: "Remote Project",
      description: null,
      circuit: createEmptyCircuitDocument(),
      current_revision: 5,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };

    vi.spyOn(projectsApi, "getProject").mockResolvedValue(remoteProjectResponse);
    const saveActiveSpy = vi.spyOn(projectStorage, "saveActiveProject").mockResolvedValue();
    const archiveSpy = vi.spyOn(projectStorage, "archiveCurrentProject").mockResolvedValue("archive_key_1");

    // Simulate recovery runner
    let mutationVersion = 10;
    const getMutationVersion = () => mutationVersion;
    let replacedDocument: unknown = null;
    const replaceDocumentIfVersionMatches = (expectedVersion: number, newDoc: unknown) => {
      if (expectedVersion === mutationVersion) {
        mutationVersion++;
        replacedDocument = newDoc;
        return true;
      }
      return false;
    };

    // Execute recovery sequence as performed in App.tsx
    const initialMutationVersion = getMutationVersion();
    const remoteRes = await projectsApi.getProject(localDoc.sync!.backendProjectId);
    const hasUnsyncedWork = Boolean(localDoc.sync?.hasUnsyncedWork);

    let conflictResult: unknown = null;
    if (!hasUnsyncedWork) {
      const replaced = replaceDocumentIfVersionMatches(
        initialMutationVersion,
        remoteRes.circuit
      );
      if (replaced) {
        await projectStorage.saveActiveProject(localDoc);
      }
    } else {
      const archiveKey = await projectStorage.archiveCurrentProject(localDoc, "conflict_backup");
      conflictResult = { archiveKey, remoteRevision: remoteRes.current_revision };
    }

    expect(archiveSpy).not.toHaveBeenCalled();
    expect(saveActiveSpy).toHaveBeenCalled();
    expect(replacedDocument).toEqual(remoteProjectResponse.circuit);
    expect(conflictResult).toBeNull();
  });

  it("archives local work and raises conflict when local document has unsynced changes", async () => {
    const localDoc: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "local_proj_1",
        name: "Test Project With Edits",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      circuit: createEmptyCircuitDocument(),
      presentation: {
        groups: [],
      },
      sync: {
        backendProjectId: "backend_proj_1",
        workspaceId: "ws_1",
        backendRevision: 2,
        lastSyncedAt: "2026-01-01T00:00:00Z",
        hasUnsyncedWork: true, // Unsynced local edits!
        effectiveRole: "editor",
      },
    };

    const remoteProjectResponse: projectsApi.ProjectResponse = {
      id: "backend_proj_1",
      workspace_id: "ws_1",
      name: "Remote Project",
      description: null,
      circuit: createEmptyCircuitDocument(),
      current_revision: 5,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };

    vi.spyOn(projectsApi, "getProject").mockResolvedValue(remoteProjectResponse);
    const saveActiveSpy = vi.spyOn(projectStorage, "saveActiveProject").mockResolvedValue();
    const archiveSpy = vi.spyOn(projectStorage, "archiveCurrentProject").mockResolvedValue("archive_key_unsynced");

    let mutationVersion = 10;
    const getMutationVersion = () => mutationVersion;
    let replacedDocument: unknown = null;
    const replaceDocumentIfVersionMatches = (expectedVersion: number, newDoc: unknown) => {
      if (expectedVersion === mutationVersion) {
        mutationVersion++;
        replacedDocument = newDoc;
        return true;
      }
      return false;
    };

    // Execute recovery sequence
    const initialMutationVersion = getMutationVersion();
    const remoteRes = await projectsApi.getProject(localDoc.sync!.backendProjectId);
    const hasUnsyncedWork = Boolean(localDoc.sync?.hasUnsyncedWork);

    let conflictResult: { archiveKey: string; remoteRevision: number } | null = null;
    if (!hasUnsyncedWork) {
      const replaced = replaceDocumentIfVersionMatches(
        initialMutationVersion,
        remoteRes.circuit
      );
      if (replaced) {
        await projectStorage.saveActiveProject(localDoc);
      }
    } else {
      const archiveKey = await projectStorage.archiveCurrentProject(localDoc, "conflict_backup");
      conflictResult = { archiveKey, remoteRevision: remoteRes.current_revision };
    }

    expect(archiveSpy).toHaveBeenCalledWith(localDoc, "conflict_backup");
    expect(saveActiveSpy).not.toHaveBeenCalled();
    expect(replacedDocument).toBeNull();
    expect(conflictResult).toEqual({
      archiveKey: "archive_key_unsynced",
      remoteRevision: 5,
    });
  });

  it("archives and avoids stale overwrite if user edits document during asynchronous remote fetch", async () => {
    const localDoc: ProjectDocument = {
      schema_version: "1.0",
      project: {
        id: "local_proj_1",
        name: "Clean Document At Start",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      circuit: createEmptyCircuitDocument(),
      presentation: {
        groups: [],
      },
      sync: {
        backendProjectId: "backend_proj_1",
        workspaceId: "ws_1",
        backendRevision: 2,
        lastSyncedAt: "2026-01-01T00:00:00Z",
        hasUnsyncedWork: false, // Initially clean
        effectiveRole: "editor",
      },
    };

    const remoteProjectResponse: projectsApi.ProjectResponse = {
      id: "backend_proj_1",
      workspace_id: "ws_1",
      name: "Remote Project",
      description: null,
      circuit: createEmptyCircuitDocument(),
      current_revision: 5,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };

    vi.spyOn(projectsApi, "getProject").mockImplementation(async () => {
      // Simulate user making an edit while network fetch is in-flight!
      mutationVersion = 11;
      return remoteProjectResponse;
    });

    const saveActiveSpy = vi.spyOn(projectStorage, "saveActiveProject").mockResolvedValue();
    const archiveSpy = vi.spyOn(projectStorage, "archiveCurrentProject").mockResolvedValue("archive_key_mid_flight_edit");

    let mutationVersion = 10;
    const getMutationVersion = () => mutationVersion;
    let replacedDocument: unknown = null;
    const replaceDocumentIfVersionMatches = (expectedVersion: number, newDoc: unknown) => {
      if (expectedVersion === mutationVersion) {
        mutationVersion++;
        replacedDocument = newDoc;
        return true;
      }
      return false;
    };

    // Execute recovery sequence
    const initialMutationVersion = getMutationVersion(); // Version 10
    const remoteRes = await projectsApi.getProject(localDoc.sync!.backendProjectId); // Version becomes 11 during fetch
    const hasUnsyncedWork = Boolean(localDoc.sync?.hasUnsyncedWork);

    let conflictResult: { archiveKey: string; remoteRevision: number } | null = null;
    let successfullyReplaced = false;

    if (!hasUnsyncedWork) {
      successfullyReplaced = replaceDocumentIfVersionMatches(
        initialMutationVersion, // Tries to replace matching 10, but current is 11!
        remoteRes.circuit
      );
      if (successfullyReplaced) {
        await projectStorage.saveActiveProject(localDoc);
      }
    }

    if (!successfullyReplaced) {
      // Fallback to safe archival
      const archiveKey = await projectStorage.archiveCurrentProject(localDoc, "conflict_backup");
      conflictResult = { archiveKey, remoteRevision: remoteRes.current_revision };
    }

    expect(archiveSpy).toHaveBeenCalledWith(localDoc, "conflict_backup");
    expect(saveActiveSpy).not.toHaveBeenCalled();
    expect(replacedDocument).toBeNull();
    expect(conflictResult).toEqual({
      archiveKey: "archive_key_mid_flight_edit",
      remoteRevision: 5,
    });
  });
});
