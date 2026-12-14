import React, { useEffect, useState, useMemo } from "react";
import {
  listProjects,
  renameProject,
  deleteProject,
  type ProjectSummaryResponse,
} from "../../api/projectsApi";
import { sessionManager } from "../../auth/sessionManager";
import { UserAccountMenu } from "../auth/UserAccountMenu";
import { LivingLogo } from "../layout/LivingLogo";

export interface ProjectDashboardProps {
  onOpenProject: (projectId: string) => void;
  onNewProject: () => void;
  onBackToEditor: () => void;
  onOpenAuthModal?: () => void;
  onOpenClaimModal?: () => void;
}

export const ProjectDashboard: React.FC<ProjectDashboardProps> = ({
  onOpenProject,
  onNewProject,
  onBackToEditor,
  onOpenAuthModal,
  onOpenClaimModal,
}) => {
  const [projects, setProjects] = useState<ProjectSummaryResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [renamingProjectId, setRenamingProjectId] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const [isRenaming, setIsRenaming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchProjects = async () => {
    try {
      setIsLoading(true);
      setErrorMessage(null);
      const data = await listProjects();
      setProjects(data);
    } catch (err: unknown) {
      setErrorMessage((err as Error)?.message || "Failed to load projects.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();
  }, []);

  const filteredProjects = useMemo(() => {
    if (!searchQuery.trim()) return projects;
    const q = searchQuery.toLowerCase().trim();
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description && p.description.toLowerCase().includes(q))
    );
  }, [projects, searchQuery]);

  const handleStartRename = (project: ProjectSummaryResponse) => {
    setRenamingProjectId(project.id);
    setRenameInput(project.name);
    setActionError(null);
  };

  const handleSaveRename = async (projectId: string) => {
    const trimmed = renameInput.trim();
    if (!trimmed) {
      setActionError("Project name cannot be empty.");
      return;
    }

    try {
      setIsRenaming(true);
      setActionError(null);
      await renameProject(projectId, trimmed);
      setRenamingProjectId(null);
      await fetchProjects();
    } catch (err: unknown) {
      setActionError((err as Error)?.message || "Failed to rename project.");
    } finally {
      setIsRenaming(false);
    }
  };

  const handleDelete = async (project: ProjectSummaryResponse) => {
    if (
      !confirm(
        `Are you sure you want to delete "${project.name}"? This cannot be undone.`
      )
    ) {
      return;
    }

    try {
      setActionError(null);
      await deleteProject(project.id);
      await fetchProjects();
    } catch (err: unknown) {
      setActionError((err as Error)?.message || "Failed to delete project.");
    }
  };

  const user = sessionManager.getUser();

  return (
    <div
      className="min-h-screen flex flex-col font-sans"
      style={{
        backgroundColor: "var(--bg-canvas, #f9fafb)",
        color: "var(--text-primary, #111827)",
      }}
    >
      {/* Top Navigation Bar */}
      <header
        className="h-14 border-b px-6 flex items-center justify-between sticky top-0 z-30 shadow-2xs backdrop-blur-md"
        style={{
          backgroundColor: "var(--bg-surface, #ffffff)",
          borderColor: "var(--border-subtle, #e5e7eb)",
        }}
      >
        <div className="flex items-center gap-6">
          <div
            className="flex items-center gap-2.5 cursor-pointer"
            onClick={onBackToEditor}
            title="Return to Circuit Editor"
          >
            <LivingLogo size={24} />
            <span className="font-bold text-sm tracking-tight text-gray-900">
              Circuit Checker
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
              Dashboard
            </span>
          </div>

          <button
            type="button"
            onClick={onBackToEditor}
            className="px-3 py-1.5 rounded-lg border text-xs font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-50 transition flex items-center gap-1.5 cursor-pointer"
            style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            <span>Open Editor</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNewProject}
            className="h-8 px-3.5 flex items-center gap-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition shadow-2xs cursor-pointer"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>New Circuit</span>
          </button>

          <UserAccountMenu
            effectiveRole="owner"
            onOpenAuthModal={onOpenAuthModal}
            onNavigateDashboard={() => {}}
            onNavigateEditor={onBackToEditor}
            onOpenClaimModal={onOpenClaimModal}
            onSessionReset={fetchProjects}
          />
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-6 space-y-6">
        {/* Banner Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-gray-900">
              {user ? `${user.display_name}'s Projects` : "Projects"}
            </h1>
            <p className="text-xs text-gray-500 mt-1">
              Manage your saved linear circuits, schematic revisions, and shared work.
            </p>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-72">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects by name..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              style={{
                borderColor: "var(--border-subtle, #e5e7eb)",
                backgroundColor: "var(--bg-surface, #ffffff)",
              }}
            />
            <svg
              className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </div>
        </div>

        {/* Global Action Error */}
        {actionError && (
          <div className="rounded-xl p-3 text-xs bg-red-50 border border-red-200 text-red-700 flex items-center justify-between">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-red-500 hover:text-red-700 font-bold"
            >
              ×
            </button>
          </div>
        )}

        {/* Content Body */}
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-4">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-40 rounded-2xl border p-5 animate-pulse bg-gray-100"
                style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}
              />
            ))}
          </div>
        ) : errorMessage ? (
          <div
            className="rounded-2xl border p-8 text-center space-y-3"
            style={{
              backgroundColor: "var(--bg-surface, #ffffff)",
              borderColor: "var(--border-subtle, #e5e7eb)",
            }}
          >
            <p className="text-xs text-red-600 font-medium">{errorMessage}</p>
            <button
              type="button"
              onClick={fetchProjects}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-800 transition"
            >
              Retry
            </button>
          </div>
        ) : filteredProjects.length === 0 ? (
          <div
            className="rounded-2xl border p-12 text-center space-y-4 shadow-xs"
            style={{
              backgroundColor: "var(--bg-surface, #ffffff)",
              borderColor: "var(--border-subtle, #e5e7eb)",
            }}
          >
            <div className="w-12 h-12 mx-auto rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900">
                {searchQuery ? "No matching circuits found" : "No circuits saved yet"}
              </h3>
              <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                {searchQuery
                  ? "Try searching for a different keyword or clear your query."
                  : "Start designing schematic circuits with resistors, capacitors, inductors, and voltage sources."}
              </p>
            </div>
            <div className="flex justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={onNewProject}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition shadow-xs cursor-pointer"
              >
                Create New Circuit
              </button>
              <button
                type="button"
                onClick={onBackToEditor}
                className="px-4 py-2 rounded-xl text-xs font-medium border hover:bg-gray-50 transition cursor-pointer"
                style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}
              >
                Open Current Editor Draft
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProjects.map((project) => {
              const role = project.role || "owner";
              const isOwner = role === "owner";
              const isRenamingThis = renamingProjectId === project.id;
              const formattedDate = new Date(project.updated_at).toLocaleDateString(
                undefined,
                {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                }
              );

              return (
                <div
                  key={project.id}
                  className="rounded-2xl border p-5 shadow-xs transition hover:shadow-md flex flex-col justify-between group"
                  style={{
                    backgroundColor: "var(--bg-surface, #ffffff)",
                    borderColor: "var(--border-subtle, #e5e7eb)",
                  }}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      {isRenamingThis ? (
                        <div className="flex-1 space-y-1">
                          <input
                            type="text"
                            value={renameInput}
                            onChange={(e) => setRenameInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleSaveRename(project.id);
                              if (e.key === "Escape") setRenamingProjectId(null);
                            }}
                            autoFocus
                            disabled={isRenaming}
                            className="w-full px-2 py-1 rounded-lg border text-xs font-semibold focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                          />
                          <div className="flex gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => handleSaveRename(project.id)}
                              disabled={isRenaming}
                              className="px-2 py-0.5 rounded text-[10px] font-semibold text-white bg-blue-600 hover:bg-blue-700"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingProjectId(null)}
                              className="px-2 py-0.5 rounded text-[10px] border hover:bg-gray-50"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1 flex-1">
                          <h2
                            onClick={() => onOpenProject(project.id)}
                            className="text-sm font-bold text-gray-900 group-hover:text-blue-600 transition cursor-pointer line-clamp-1"
                            title={project.name}
                          >
                            {project.name}
                          </h2>
                          {project.description && (
                            <p className="text-[11px] text-gray-500 line-clamp-2">
                              {project.description}
                            </p>
                          )}
                        </div>
                      )}

                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-bold border shrink-0 ${
                          role === "owner"
                            ? "bg-purple-50 text-purple-700 border-purple-200"
                            : role === "editor"
                            ? "bg-blue-50 text-blue-700 border-blue-200"
                            : "bg-gray-50 text-gray-600 border-gray-200"
                        }`}
                      >
                        {role}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-gray-400">
                      <span>Rev {project.current_revision}</span>
                      <span>•</span>
                      <span>Updated {formattedDate}</span>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-between pt-4 mt-4 border-t"
                    style={{ borderColor: "var(--border-subtle, #f3f4f6)" }}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProject(project.id)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition cursor-pointer shadow-2xs"
                    >
                      Open in Editor
                    </button>

                    <div className="flex items-center gap-1 text-gray-400">
                      <button
                        type="button"
                        onClick={() => handleStartRename(project)}
                        disabled={role === "viewer"}
                        className="p-1.5 rounded-lg hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer disabled:opacity-30"
                        title="Rename Project"
                      >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                      </button>

                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => handleDelete(project)}
                          className="p-1.5 rounded-lg hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                          title="Delete Project"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};
