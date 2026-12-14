import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { ProjectDashboard } from "../ProjectDashboard";
import * as projectsApi from "../../../api/projectsApi";
import { sessionManager } from "../../../auth/sessionManager";

describe("ProjectDashboard", () => {
  const mockOpenProject = vi.fn();
  const mockNewProject = vi.fn();
  const mockBackToEditor = vi.fn();
  const mockOpenAuthModal = vi.fn();
  const mockOpenClaimModal = vi.fn();

  const sampleProjects: projectsApi.ProjectSummaryResponse[] = [
    {
      id: "proj_1",
      workspace_id: "ws_1",
      name: "RC Lowpass Filter",
      description: "First order RC filter",
      current_revision: 3,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T12:00:00Z",
      role: "owner",
    },
    {
      id: "proj_2",
      workspace_id: "ws_1",
      name: "RLC Bandpass Resonator",
      description: null,
      current_revision: 1,
      created_at: "2026-01-02T00:00:00Z",
      updated_at: "2026-01-03T12:00:00Z",
      role: "editor",
    },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
    mockOpenProject.mockClear();
    mockNewProject.mockClear();
    mockBackToEditor.mockClear();
    mockOpenAuthModal.mockClear();
    mockOpenClaimModal.mockClear();
    vi.spyOn(sessionManager, "getOrInitSession").mockResolvedValue("test_tok");
    vi.spyOn(sessionManager, "getUser").mockReturnValue({
      id: "usr_alice",
      email: "alice@circuits.dev",
      display_name: "Alice",
      created_at: "2026-01-01T00:00:00Z",
    });
  });

  it("fetches and renders projects list", async () => {
    vi.spyOn(projectsApi, "listProjects").mockResolvedValue(sampleProjects);

    await act(async () => {
      render(
        <ProjectDashboard
          onOpenProject={mockOpenProject}
          onNewProject={mockNewProject}
          onBackToEditor={mockBackToEditor}
          onOpenAuthModal={mockOpenAuthModal}
          onOpenClaimModal={mockOpenClaimModal}
        />
      );
    });

    expect(screen.getByText("RC Lowpass Filter")).toBeDefined();
    expect(screen.getByText("RLC Bandpass Resonator")).toBeDefined();
    expect(screen.getByText("Rev 3")).toBeDefined();
    expect(screen.getAllByText("owner").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("editor").length).toBeGreaterThanOrEqual(1);
  });

  it("filters projects by search query", async () => {
    vi.spyOn(projectsApi, "listProjects").mockResolvedValue(sampleProjects);

    await act(async () => {
      render(
        <ProjectDashboard
          onOpenProject={mockOpenProject}
          onNewProject={mockNewProject}
          onBackToEditor={mockBackToEditor}
        />
      );
    });

    const searchInput = screen.getByPlaceholderText(/Search projects/i);
    fireEvent.change(searchInput, { target: { value: "Bandpass" } });

    expect(screen.queryByText("RC Lowpass Filter")).toBeNull();
    expect(screen.getByText("RLC Bandpass Resonator")).toBeDefined();
  });

  it("triggers onOpenProject when clicking Open in Editor", async () => {
    vi.spyOn(projectsApi, "listProjects").mockResolvedValue(sampleProjects);

    await act(async () => {
      render(
        <ProjectDashboard
          onOpenProject={mockOpenProject}
          onNewProject={mockNewProject}
          onBackToEditor={mockBackToEditor}
        />
      );
    });

    const openButtons = screen.getAllByRole("button", { name: /Open in Editor/i });
    fireEvent.click(openButtons[0]);

    expect(mockOpenProject).toHaveBeenCalledWith("proj_1");
  });

  it("triggers onNewProject and onBackToEditor navigation", async () => {
    vi.spyOn(projectsApi, "listProjects").mockResolvedValue([]);

    await act(async () => {
      render(
        <ProjectDashboard
          onOpenProject={mockOpenProject}
          onNewProject={mockNewProject}
          onBackToEditor={mockBackToEditor}
        />
      );
    });

    const newBtn = screen.getAllByRole("button", { name: /New Circuit/i })[0];
    fireEvent.click(newBtn);
    expect(mockNewProject).toHaveBeenCalledTimes(1);

    const backBtn = screen.getAllByRole("button", { name: /Open Editor/i })[0];
    fireEvent.click(backBtn);
    expect(mockBackToEditor).toHaveBeenCalledTimes(1);
  });

  it("allows renaming a project", async () => {
    vi.spyOn(projectsApi, "listProjects").mockResolvedValue(sampleProjects);
    vi.spyOn(projectsApi, "renameProject").mockResolvedValue({
      id: "proj_1",
      workspace_id: "ws_1",
      name: "Renamed RC Filter",
      description: "First order RC filter",
      current_revision: 3,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T12:00:00Z",
    });

    await act(async () => {
      render(
        <ProjectDashboard
          onOpenProject={mockOpenProject}
          onNewProject={mockNewProject}
          onBackToEditor={mockBackToEditor}
        />
      );
    });

    const renameBtn = screen.getAllByTitle("Rename Project")[0];
    fireEvent.click(renameBtn);

    const input = screen.getByDisplayValue("RC Lowpass Filter");
    fireEvent.change(input, { target: { value: "Renamed RC Filter" } });

    const saveBtn = screen.getByRole("button", { name: /Save/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    expect(projectsApi.renameProject).toHaveBeenCalledWith("proj_1", "Renamed RC Filter");
  });
});
