import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { RevisionConflictModal } from "../RevisionConflictModal";
import { createEmptyCircuitDocument } from "../../../utils/circuitAdapter";
import type { ProjectDocument } from "../../../types/project";

describe("RevisionConflictModal", () => {
  const fallback = createEmptyCircuitDocument();
  const remoteDoc: ProjectDocument = {
    schema_version: "1.0",
    project: { id: "p1", name: "Remote Schematic", createdAt: "2026-01-01", updatedAt: "2026-01-02" },
    circuit: fallback,
    presentation: { groups: [] },
  };

  const conflictDetails = {
    remoteDoc,
    remoteRevision: 5,
    archiveKey: "archived_p1_12345_abc",
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("does not render when open is false", () => {
    render(
      <RevisionConflictModal
        open={false}
        conflictDetails={conflictDetails}
        onFork={vi.fn()}
        onLoadRemote={vi.fn()}
        onReplaceRemote={vi.fn()}
      />
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders conflict details and archive key", () => {
    render(
      <RevisionConflictModal
        open={true}
        conflictDetails={conflictDetails}
        onFork={vi.fn()}
        onLoadRemote={vi.fn()}
        onReplaceRemote={vi.fn()}
      />
    );

    expect(screen.getByRole("dialog")).toBeDefined();
    expect(screen.getByText("Revision Conflict Detected")).toBeDefined();
    expect(screen.getByText(/A newer revision \(r5\) exists on the server/)).toBeDefined();
    expect(screen.getByText("archived_p1_12345_abc")).toBeDefined();
  });

  it("triggers onFork when Fork button is clicked", async () => {
    const onFork = vi.fn().mockResolvedValue(undefined);
    render(
      <RevisionConflictModal
        open={true}
        conflictDetails={conflictDetails}
        onFork={onFork}
        onLoadRemote={vi.fn()}
        onReplaceRemote={vi.fn()}
      />
    );

    const forkBtn = screen.getByText(/1\. Fork as New Project/);
    fireEvent.click(forkBtn);

    await waitFor(() => {
      expect(onFork).toHaveBeenCalledTimes(1);
    });
  });

  it("triggers onLoadRemote when Load Remote button is clicked", async () => {
    const onLoadRemote = vi.fn().mockResolvedValue(undefined);
    render(
      <RevisionConflictModal
        open={true}
        conflictDetails={conflictDetails}
        onFork={vi.fn()}
        onLoadRemote={onLoadRemote}
        onReplaceRemote={vi.fn()}
      />
    );

    const loadBtn = screen.getByText(/2\. Load Remote Version/);
    fireEvent.click(loadBtn);

    await waitFor(() => {
      expect(onLoadRemote).toHaveBeenCalledTimes(1);
    });
  });

  it("triggers onReplaceRemote when Replace Remote button is clicked", async () => {
    const onReplaceRemote = vi.fn().mockResolvedValue(undefined);
    render(
      <RevisionConflictModal
        open={true}
        conflictDetails={conflictDetails}
        canReplaceRemote={true}
        onFork={vi.fn()}
        onLoadRemote={vi.fn()}
        onReplaceRemote={onReplaceRemote}
      />
    );

    const replaceBtn = screen.getByText(/3\. Replace Remote Version/);
    fireEvent.click(replaceBtn);

    await waitFor(() => {
      expect(onReplaceRemote).toHaveBeenCalledTimes(1);
    });
  });
});
