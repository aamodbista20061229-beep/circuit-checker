import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { ThemeProvider } from "./context/ThemeContext";
import { TopToolbar } from "./components/layout/TopToolbar";
import { PanelSplitter } from "./components/layout/PanelSplitter";
import { WorkspaceSidebar } from "./components/layout/WorkspaceSidebar";
import { ContextualInspector } from "./components/layout/ContextualInspector";
import {
  CircuitCanvas,
  ActiveManipulationState,
  CircuitCanvasHandle,
} from "./components/canvas/CircuitCanvas";
import { ComponentBrowserModal } from "./components/browser/ComponentBrowserModal";
import { COMPONENT_CATALOG } from "./data/componentCatalog";
import { useCircuitEditor } from "./hooks/useCircuitEditor";
import { useSimulation } from "./hooks/useSimulation";
import { AnalysisMode, ComponentCatalogItem } from "./types/workspace";
import { ResultsDock } from "./components/results/ResultsDock";
import { KeyboardHelpPanel } from "./components/layout/KeyboardHelpPanel";
import { WaveformStudioModal } from "./components/studio/WaveformStudioModal";
import { useAgent } from "./hooks/useAgent";
import { AgentPanel } from "./components/agent/AgentPanel";
import { DockSplitter } from "./components/layout/DockSplitter";
import {
  WorkspacePreferences,
  LayoutPresetId,
  LAYOUT_PRESETS,
  loadWorkspacePreferences,
  saveWorkspacePreferences,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_MAX_WIDTH,
  INSPECTOR_MIN_WIDTH,
  INSPECTOR_MAX_WIDTH,
  DOCK_MIN_HEIGHT,
  DOCK_MAX_HEIGHT,
  DOCK_MIN_WIDTH,
  DOCK_MAX_WIDTH,
} from "./utils/workspacePreferences";
import {
  loadActiveProject,
  saveActiveProject,
  preserveDraftBeforeReplacement,
} from "./utils/projectStorage";
import { isCircuitAndPresentationEqual } from "./utils/projectEquality";
import { createEmptyProjectDocument, type ProjectDocument } from "./types/project";
import type { CircuitDocument } from "./types/circuit";
import {
  saveRevision,
  executeRemoteUndo,
  executeRemoteRedo,
  openRemoteProject,
  resolveConflictFork,
  resolveConflictLoadRemote,
  resolveConflictReplaceRemote,
  type SaveRevisionResult,
} from "./services/projectSyncService";
import { useCollaboration } from "./hooks/useCollaboration";
import { RevisionConflictModal } from "./components/auth/RevisionConflictModal";
import { LandingPage } from "./components/landing/LandingPage";
import { ProjectDashboard } from "./components/dashboard/ProjectDashboard";
import { AuthModal } from "./components/auth/AuthModal";
import { ClaimProjectsModal } from "./components/auth/ClaimProjectsModal";
import { ShareProjectModal } from "./components/auth/ShareProjectModal";
import { InvitationAcceptModal } from "./components/auth/InvitationAcceptModal";
import { extractAndScrubInvitationToken, loadInvitationPreview } from "./auth/invitationHandler";
import type { InvitationPreview } from "./auth/types";

import {
  componentToDisplayParams,
  createEmptyCircuitDocument,
  toBackendAnalysisMode,
  toCatalogType,
} from "./utils/circuitAdapter";
import { computeCircuitRouting } from "./utils/wireGeometry";

export type AppView = "landing" | "editor" | "dashboard";

export function parseRoute(hash: string): AppView {
  const normalized = (hash || "").replace(/^#\/?/, "").toLowerCase();
  if (normalized.startsWith("invite=")) {
    return "editor";
  }
  if (normalized === "landing") {
    return "landing";
  }
  if (normalized === "dashboard") {
    return "dashboard";
  }
  return "editor";
}



const WorkspaceApp: React.FC = () => {
  const [preferences, setPreferences] = useState<WorkspacePreferences>(() =>
    loadWorkspacePreferences(),
  );
  const [activePlacementItem, setActivePlacementItem] = useState<ComponentCatalogItem | null>(null);
  const [currentProjectDoc, setCurrentProjectDoc] = useState<ProjectDocument | null>(null);
  const [placementRotation, setPlacementRotation] = useState<number>(0);
  const [isPropertiesOpen, setIsPropertiesOpen] = useState<boolean>(false);
  const [isComponentBrowserOpen, setIsComponentBrowserOpen] = useState<boolean>(false);
  const [isContextMenuOpen, setIsContextMenuOpen] = useState<boolean>(false);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const [isWaveformStudioOpen, setIsWaveformStudioOpen] = useState<boolean>(false);
  const [isWaveformStudioMinimized, setIsWaveformStudioMinimized] = useState<boolean>(false);
  const [canvasManipulation, setCanvasManipulation] = useState<ActiveManipulationState>({
    activeSources: new Set(),
    isManipulating: false,
  });
  const canvasRef = useRef<CircuitCanvasHandle>(null);

  // App view routing
  const [currentView, setCurrentView] = useState<AppView>(() => {
    if (typeof window !== "undefined") {
      return parseRoute(window.location.hash);
    }
    return "editor";
  });

  const navigate = useCallback((view: AppView) => {
    setCurrentView(view);
    if (typeof window !== "undefined") {
      window.location.hash = `#/${view}`;
    }
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      setCurrentView(parseRoute(window.location.hash));
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  // Modal dialog states
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<"login" | "register">("login");
  const [isClaimModalOpen, setIsClaimModalOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(null);
  const [invitationPreview, setInvitationPreview] = useState<InvitationPreview | null>(null);

  // Extract and load invitation token if present in URL
  useEffect(() => {
    const token = extractAndScrubInvitationToken();
    if (token) {
      setPendingInviteToken(token);
      void loadInvitationPreview(token)
        .then((preview) => {
          setInvitationPreview(preview);
          setIsInviteModalOpen(true);
        })
        .catch((err) => {
          console.error("Failed to load invitation preview:", err);
        });
    }
  }, []);

  // Synchronous ref for centralized keydown coordination without stale closures
  const coordinatorStateRef = useRef({
    isComponentBrowserOpen,
    isContextMenuOpen,
    isPropertiesOpen,
    isManipulating: canvasManipulation.isManipulating,
    smartAssistanceEnabled: preferences.smartAssistanceEnabled,
  });
  coordinatorStateRef.current = {
    isComponentBrowserOpen,
    isContextMenuOpen,
    isPropertiesOpen,
    isManipulating: canvasManipulation.isManipulating,
    smartAssistanceEnabled: preferences.smartAssistanceEnabled,
  };

  // Sync preferences to localStorage on changes
  useEffect(() => {
    saveWorkspacePreferences(preferences);
  }, [preferences]);

  // Responsive screen size tracking (< 1024px)
  const [isNarrowScreen, setIsNarrowScreen] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth < 1024;
    }
    return false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsNarrowScreen(window.innerWidth < 1024);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const effectiveSidebarCollapsed = preferences.isSidebarCollapsed || isNarrowScreen;
  const effectiveSidebarWidth = effectiveSidebarCollapsed ? 0 : preferences.sidebarWidth;
  const isBottomDock = preferences.dockPosition === "bottom";

  const handleSidebarResize = (newWidth: number) => {
    setPreferences((prev) => ({
      ...prev,
      sidebarWidth: newWidth,
      activePreset: "custom",
    }));
  };

  const handleToggleSidebar = () => {
    setPreferences((prev) => ({
      ...prev,
      isSidebarCollapsed: !prev.isSidebarCollapsed,
      activePreset: "custom",
    }));
  };

  const handleInspectorResize = (newWidth: number) => {
    setPreferences((prev) => ({
      ...prev,
      inspectorWidth: newWidth,
      activePreset: "custom",
    }));
  };

  const handleToggleInspector = () => {
    setPreferences((prev) => ({
      ...prev,
      isInspectorCollapsed: !prev.isInspectorCollapsed,
      activePreset: "custom",
    }));
  };
  void handleToggleInspector;

  const handleToggleDockCollapse = () => {
    setPreferences((prev) => ({
      ...prev,
      isDockCollapsed: !prev.isDockCollapsed,
      activePreset: "custom",
    }));
  };

  const handleDockResize = (newSize: number) => {
    setPreferences((prev) => ({
      ...prev,
      ...(prev.dockPosition === "bottom"
        ? { dockHeight: newSize }
        : { dockWidth: newSize }),
      activePreset: "custom",
    }));
  };

  const handleSelectPreset = (presetId: LayoutPresetId) => {
    const preset = LAYOUT_PRESETS[presetId];
    if (preset) {
      setPreferences((prev) => preset.apply(prev));
    }
  };

  const handleToggleSmartAssistance = () => {
    setPreferences((prev) => ({
      ...prev,
      smartAssistanceEnabled: !prev.smartAssistanceEnabled,
    }));
  };

  const editor = useCircuitEditor();
  const routing = useMemo(
    () => computeCircuitRouting(editor.circuit),
    [editor.circuit],
  );

  // Properties Inspector is visible only when properties are explicitly open AND an element is selected
  const hasSelectedElement = Boolean(
    editor.selectedComponentId ||
    editor.selectedJunctionId ||
    editor.selectedConnectionId ||
    editor.selectedGroupId ||
    (editor.selectedNodeIds && editor.selectedNodeIds.size > 0) ||
    (editor.selectedEdgeIds && editor.selectedEdgeIds.size > 0)
  );
  const effectiveInspectorCollapsed = preferences.isInspectorCollapsed || isNarrowScreen || !isPropertiesOpen || !hasSelectedElement;
  const effectiveInspectorWidth = effectiveInspectorCollapsed ? 0 : preferences.inspectorWidth;

  // IndexedDB Project Persistence: Load project on mount
  const isLoadedRef = useRef(false);
  useEffect(() => {
    let isMounted = true;
    async function initStorage() {
      try {
        const stored = await loadActiveProject(editor.circuit);
        if (isMounted && stored) {
          setCurrentProjectDoc(stored);
          editor.loadProject(stored.circuit, stored.presentation.groups, undefined, "initial");
        }
      } catch {
        // Safe fallback to default circuit
      } finally {
        if (isMounted) isLoadedRef.current = true;
      }
    }
    void initStorage();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isLoadedRef.current) return;

    // Check mutation source and structural equality against the current project document
    const mutationSource = editor.getLastMutationSource();

    if (currentProjectDoc) {
      const isUnchanged = isCircuitAndPresentationEqual(
        editor.circuit,
        editor.groups,
        currentProjectDoc.circuit,
        currentProjectDoc.presentation?.groups
      );

      // If document state is structurally identical or mutation originated from remote/initial hydration,
      // do not mark hasUnsyncedWork or schedule a backend revision save.
      if (isUnchanged || mutationSource === "remote" || mutationSource === "initial") {
        return;
      }
    }

    const timer = setTimeout(async () => {
      const updatedDoc: ProjectDocument = currentProjectDoc
        ? {
            ...currentProjectDoc,
            circuit: editor.circuit,
            presentation: { groups: editor.groups },
            project: { ...currentProjectDoc.project, updatedAt: new Date().toISOString() },
            sync: currentProjectDoc.sync ? { ...currentProjectDoc.sync, hasUnsyncedWork: true } : undefined,
          }
        : {
            ...createEmptyProjectDocument(editor.circuit),
            presentation: { groups: editor.groups },
          };

      setCurrentProjectDoc(updatedDoc);
      await saveActiveProject(updatedDoc);

      if (updatedDoc.sync) {
        try {
          const res = await saveRevision(updatedDoc);
          if (res.status === "saved" && res.updatedDoc) {
            setCurrentProjectDoc(res.updatedDoc);
            if (res.opId) {
              editor.recordCommittedOpId(res.opId);
            }
          }
        } catch (err) {
          console.warn("Backend project revision sync deferred:", err);
        }
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [editor.circuit, editor.groups, editor.getLastMutationSource, currentProjectDoc]);

  const simulation = useSimulation({
    circuit: editor.circuit,
    unroutableConnectionIds: routing.unroutableConnectionIds,
    isManipulating: canvasManipulation.isManipulating,
    manipulationReason: canvasManipulation.reason,
  });

  const handleApplyAgentChanges = useCallback(
    async (resultingDoc: CircuitDocument, _summary: string) => {
      editor.loadProject(resultingDoc, editor.groups, undefined, "local");
      if (currentProjectDoc) {
        const updatedDoc: ProjectDocument = {
          ...currentProjectDoc,
          circuit: resultingDoc,
        };
        await saveActiveProject(updatedDoc);
        setCurrentProjectDoc(updatedDoc);
      }
    },
    [editor, currentProjectDoc],
  );

  const agent = useAgent({
    projectId: currentProjectDoc?.sync?.backendProjectId || null,
    currentCircuit: editor.circuit,
    onApplyChanges: handleApplyAgentChanges,
  });

  const [conflictDetails, setConflictDetails] = useState<
    NonNullable<SaveRevisionResult["conflictDetails"]> | null
  >(null);

  // Recovery concurrency guard and queue ref
  const isRecoveringRef = useRef(false);
  const pendingRevisionRef = useRef<number | null>(null);

  const handleRevisionGap = useCallback(
    async (remoteRevision: number) => {
      const activeDoc = currentProjectDoc;
      if (!activeDoc || !activeDoc.sync) return;

      const localRevision = activeDoc.sync.backendRevision;

      // Rule 1: Stale / current frame rejection
      if (remoteRevision <= localRevision) {
        return;
      }

      // Rule 5: Concurrent recovery coalescing
      if (isRecoveringRef.current) {
        pendingRevisionRef.current = Math.max(
          pendingRevisionRef.current ?? 0,
          remoteRevision
        );
        return;
      }

      isRecoveringRef.current = true;
      try {
        // Rule 4: Dirty conflict handling (local unsynced work present)
        if (activeDoc.sync.hasUnsyncedWork) {
          const res = await saveRevision(activeDoc);
          if (res.status === "conflict" && res.conflictDetails) {
            setConflictDetails(res.conflictDetails);
          } else if (res.status === "saved" && res.updatedDoc) {
            setCurrentProjectDoc(res.updatedDoc);
            if (res.opId) {
              editor.recordCommittedOpId(res.opId);
            }
          }
          return;
        }

        // Rules 2 & 3: Clean catch-up (linear or multi-step gap)
        const remoteDoc = await openRemoteProject(
          activeDoc.sync.backendProjectId,
          editor.circuit
        );
        setCurrentProjectDoc(remoteDoc);
        editor.loadProject(remoteDoc.circuit, remoteDoc.presentation.groups, undefined, "remote");
      } catch (err) {
        console.error("Revision gap catch-up error:", err);
      } finally {
        isRecoveringRef.current = false;
        const queued = pendingRevisionRef.current;
        pendingRevisionRef.current = null;
        if (
          queued != null &&
          currentProjectDoc?.sync &&
          queued > currentProjectDoc.sync.backendRevision
        ) {
          void handleRevisionGap(queued);
        }
      }
    },
    [currentProjectDoc, editor]
  );

  const collaboration = useCollaboration({
    projectId: currentProjectDoc?.sync?.backendProjectId ?? null,
    currentProjectDoc,
    circuit: editor.circuit,
    isSimulating: simulation.isSimulating,
    lastRunTimestamp: simulation.lastRunTimestamp,
    onApplyRemoteSimulation: simulation.applySharedSimulationResult,
    onApplyRemoteSimulationFailure: simulation.applySharedSimulationFailure,
    onRevisionGap: handleRevisionGap,
  });

  // Automatically open Waveform Studio when transient simulation finishes with results
  useEffect(() => {
    if (simulation.snapshot?.mode === "transient") {
      setIsWaveformStudioOpen(true);
      setIsWaveformStudioMinimized(false);
    }
  }, [simulation.snapshot]);


  const handleUndo = useCallback(async () => {
    const backendProjectId = currentProjectDoc?.sync?.backendProjectId;
    const targetOpId = editor.getCurrentOpId();
    if (backendProjectId && targetOpId) {
      try {
        const res = await executeRemoteUndo(backendProjectId, targetOpId);
        if (res.success && res.updatedDoc) {
          setCurrentProjectDoc(res.updatedDoc);
          editor.loadProject(res.updatedDoc.circuit, res.updatedDoc.presentation.groups);
          return;
        } else if (res.conflictMessage) {
          console.warn("Collaborative undo conflict:", res.conflictMessage);
          return;
        }
      } catch (err) {
        console.error("Collaborative undo failed:", err);
      }
    }
    editor.undo();
  }, [currentProjectDoc, editor]);

  const handleRedo = useCallback(async () => {
    const backendProjectId = currentProjectDoc?.sync?.backendProjectId;
    const targetOpId = editor.getNextRedoOpId();
    if (backendProjectId && targetOpId) {
      try {
        const res = await executeRemoteRedo(backendProjectId, targetOpId);
        if (res.success && res.updatedDoc) {
          setCurrentProjectDoc(res.updatedDoc);
          editor.loadProject(res.updatedDoc.circuit, res.updatedDoc.presentation.groups);
          return;
        } else if (res.conflictMessage) {
          console.warn("Collaborative redo conflict:", res.conflictMessage);
          return;
        }
      } catch (err) {
        console.error("Collaborative redo failed:", err);
      }
    }
    editor.redo();
  }, [currentProjectDoc, editor]);

  const { setCenter, getZoom } = useReactFlow();

  const selectedInstance = useMemo(
    () => editor.circuit.components.find((c) => c.id === editor.selectedComponentId) ?? null,
    [editor.circuit.components, editor.selectedComponentId],
  );

  const selectedCatalogItem = useMemo(() => {
    if (selectedInstance) {
      const catType = toCatalogType(selectedInstance.type);
      return COMPONENT_CATALOG.find((item) => item.type === catType) ?? null;
    }
    return null;
  }, [selectedInstance]);

  const currentParams = useMemo(() => {
    if (selectedInstance) {
      return componentToDisplayParams(selectedInstance);
    }
    return undefined;
  }, [selectedInstance]);

  const handleAnalysisModeChange = (mode: AnalysisMode) => {
    if (mode === "Auto") {
      editor.resetToAutoMode();
    } else {
      editor.setSelectedAnalysisMode(toBackendAnalysisMode(mode));
    }
  };

  const handleResetToAutoMode = () => {
    editor.resetToAutoMode();
  };

  const handleSelectPlacedComponent = (id: string) => {
    editor.setSelectedComponentId(id);
    setIsPropertiesOpen(true);
    setActivePlacementItem(null);
    const comp = editor.circuit.components.find((c) => c.id === id);
    if (comp?.visual?.position) {
      try {
        setCenter(comp.visual.position.x, comp.visual.position.y, {
          duration: 300,
          zoom: getZoom?.() ?? 1,
        });
      } catch {
        // Safe fallback if viewport not yet initialized
      }
    }
  };

  const handleSelectFromBrowser = useCallback((item: ComponentCatalogItem) => {
    setActivePlacementItem(item);
    setPlacementRotation(0);
    setIsComponentBrowserOpen(false);
    canvasRef.current?.focusCanvas();
  }, []);

  // Centralized global Escape and Component Browser shortcut coordinator
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!target || !(target instanceof HTMLElement)) return false;
      const tagName = target.tagName;
      return (
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        target.isContentEditable ||
        target.getAttribute("role") === "textbox"
      );
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (currentView !== "editor") {
        return;
      }

      if (isAuthModalOpen || isClaimModalOpen || isShareModalOpen || isInviteModalOpen) {
        if (event.key === "Escape") {
          setIsAuthModalOpen(false);
          setIsClaimModalOpen(false);
          setIsShareModalOpen(false);
          setIsInviteModalOpen(false);
        }
        return;
      }

      // 1. Centralized Escape Coordinator
      if (event.key === "Escape") {
        const state = coordinatorStateRef.current;

        // Priority 1: Component Browser Modal
        if (state.isComponentBrowserOpen) {
          event.preventDefault();
          setIsComponentBrowserOpen(false);
          return;
        }

        // Priority 2: Context Menu
        if (state.isContextMenuOpen) {
          event.preventDefault();
          canvasRef.current?.closeContextMenu({ restoreFocus: true });
          return;
        }

        // Priority 3: Properties Panel
        if (state.isPropertiesOpen) {
          event.preventDefault();
          setIsPropertiesOpen(false);
          return;
        }

        // Priority 4: Canvas Cancellations (node drag -> placement -> wire draft -> active tool -> selection)
        const handled = canvasRef.current?.handleEscape();
        if (handled) {
          event.preventDefault();
          return;
        }
        return;
      }

      // 2. Component Browser Shortcuts ('P', 'p', or '/')
      if (event.key === "/" || event.key === "p" || event.key === "P") {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (isEditableTarget(event.target)) return;
        if (coordinatorStateRef.current.isComponentBrowserOpen) return;
        if (coordinatorStateRef.current.isManipulating) return;

        event.preventDefault();
        event.stopPropagation();
        setIsComponentBrowserOpen(true);
        return;
      }

      // 4. F2 shortcut: Rename Group if a group or group element is selected
      if (event.key === "F2" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (isEditableTarget(event.target)) return;
        // Check if there is an active group selected
        const selGroup = editor.groups.find((g) => {
          if (editor.selectedGroupId === g.id) return true;
          if (editor.selectedNodeIds.size > 0 && Array.from(editor.selectedNodeIds).every((id) => g.memberIds.includes(id))) {
            return true;
          }
          return false;
        });
        if (selGroup) {
          event.preventDefault();
          const newName = window.prompt("Rename group:", selGroup.name);
          if (newName && newName.trim()) {
            editor.renameGroup(selGroup.id, newName.trim());
          }
        }
        return;
      }
      // 3. Smart Assistance Shortcut (Alt+S)
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (event.key === "s" || event.key === "S")
      ) {
        if (isEditableTarget(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        handleToggleSmartAssistance();
        return;
      }

      // 4. Edit Parameter Shortcut ('e' or 'E') when an element is selected
      if (
        (event.key === "e" || event.key === "E") &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        if (isEditableTarget(event.target)) return;
        if (
          editor.selectedComponentId ||
          editor.selectedJunctionId ||
          editor.selectedConnectionId ||
          editor.selectedGroupId ||
          (editor.selectedNodeIds && editor.selectedNodeIds.size > 0) ||
          (editor.selectedEdgeIds && editor.selectedEdgeIds.size > 0)
        ) {
          event.preventDefault();
          setIsPropertiesOpen(true);
          setTimeout(() => {
            const input = document.getElementById("cb-prop-primary-val") as HTMLInputElement | null;
            if (input) {
              input.focus();
              input.select();
            }
          }, 30);
          return;
        }
      }
      // 5. Help Panel Shortcut (Ctrl/Cmd + H or '?')
      if (
        ((event.ctrlKey || event.metaKey) && (event.key === "h" || event.key === "H")) ||
        (!event.ctrlKey && !event.metaKey && !event.altKey && event.key === "?")
      ) {
        if (isEditableTarget(event.target)) return;
        event.preventDefault();
        setIsHelpOpen((prev) => !prev);
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <>
      {currentView === "landing" && (
        <LandingPage
          onNavigateEditor={() => navigate("editor")}
          onNavigateDashboard={() => navigate("dashboard")}
          onOpenAuthModal={(mode) => {
            setAuthInitialMode(mode || "login");
            setIsAuthModalOpen(true);
          }}
        />
      )}

      {currentView === "dashboard" && (
        <ProjectDashboard
          onOpenProject={async (projectId) => {
            try {
              if (currentProjectDoc) {
                await saveActiveProject({
                  ...currentProjectDoc,
                  circuit: editor.circuit,
                  presentation: { groups: editor.groups },
                });
              }
              const loaded = await openRemoteProject(projectId, editor.circuit);
              setCurrentProjectDoc(loaded);
              editor.loadProject(loaded.circuit, loaded.presentation.groups, undefined, "remote");
              navigate("editor");
            } catch (err) {
              console.error("Failed to load project:", err);
            }
          }}
          onNewProject={async () => {
            try {
              const activeDoc: ProjectDocument = currentProjectDoc
                ? {
                    ...currentProjectDoc,
                    circuit: editor.circuit,
                    presentation: { groups: editor.groups },
                  }
                : (await loadActiveProject(editor.circuit)) || createEmptyProjectDocument(editor.circuit);

              // Preserve unsaved active local draft before replacing with empty circuit
              await preserveDraftBeforeReplacement(activeDoc);

              const emptyCircuit = createEmptyCircuitDocument();
              const emptyDoc = createEmptyProjectDocument(emptyCircuit, "Untitled Circuit");
              setCurrentProjectDoc(emptyDoc);
              editor.loadProject(emptyCircuit, [], undefined, "initial");
              await saveActiveProject(emptyDoc);
              navigate("editor");
            } catch (err) {
              console.error("Failed to create new project safely:", err);
            }
          }}
          onBackToEditor={() => navigate("editor")}
          onOpenAuthModal={() => {
            setAuthInitialMode("login");
            setIsAuthModalOpen(true);
          }}
          onOpenClaimModal={() => setIsClaimModalOpen(true)}
        />
      )}

      <div
        id="workspace-root"
        className="h-screen w-screen overflow-hidden"
        style={{
          backgroundColor: "var(--bg-main)",
          color: "var(--text-primary)",
          display: currentView === "editor" ? "grid" : "none",
          gridTemplateAreas: isBottomDock
            ? agent.isOpen
              ? `
                  "toolbar toolbar   toolbar   toolbar"
                  "sidebar canvas    inspector agent"
                  "dock    dock      dock      agent"
                `
              : `
                  "toolbar toolbar   toolbar"
                  "sidebar canvas    inspector"
                  "dock    dock      dock"
                `
            : agent.isOpen
              ? `
                  "toolbar toolbar   toolbar   toolbar toolbar"
                  "sidebar canvas    inspector agent   dock"
                `
              : `
                  "toolbar toolbar   toolbar   toolbar"
                  "sidebar canvas    inspector dock"
                `,
          gridTemplateColumns: isBottomDock
            ? `${effectiveSidebarWidth}px 1fr ${effectiveInspectorWidth}px${agent.isOpen ? " 360px" : ""}`
            : `${effectiveSidebarWidth}px 1fr ${effectiveInspectorWidth}px${agent.isOpen ? " 360px" : ""} ${
                preferences.isDockCollapsed ? 38 : preferences.dockWidth
              }px`,
          gridTemplateRows: isBottomDock
            ? `var(--toolbar-height, 36px) 1fr ${
                preferences.isDockCollapsed ? 38 : preferences.dockHeight
              }px`
            : "var(--toolbar-height, 36px) 1fr",
        }}
      >
        <header style={{ gridArea: "toolbar" }} className="w-full">
          <TopToolbar
            collaborators={collaboration.collaborators}
            connectionStatus={collaboration.connectionStatus}
            effectiveRole={currentProjectDoc?.sync?.effectiveRole || "local"}
            onToggleAgent={() => agent.setIsOpen(!agent.isOpen)}
            isAgentOpen={agent.isOpen}
            isAgentReviewPending={agent.status === "review_pending"}
            onOpenShareModal={() => setIsShareModalOpen(true)}
            onOpenAuthModal={(mode) => {
              setAuthInitialMode(mode || "login");
              setIsAuthModalOpen(true);
            }}
            onNavigateDashboard={() => navigate("dashboard")}
            onNavigateLanding={() => navigate("landing")}
            onOpenClaimModal={() => setIsClaimModalOpen(true)}
            onSessionReset={() => {
              const emptyCircuit = createEmptyCircuitDocument();
              const emptyDoc = createEmptyProjectDocument(emptyCircuit, "Untitled Circuit");
              setCurrentProjectDoc(emptyDoc);
              editor.loadProject(emptyCircuit, [], undefined, "initial");
              void saveActiveProject(emptyDoc);
            }}
          analysisMode={
            editor.selectedAnalysisMode === "auto"
              ? "Auto"
              : editor.selectedAnalysisMode === "ac"
              ? "AC"
              : editor.selectedAnalysisMode === "transient"
              ? "Transient"
              : "DC"
          }
          onAnalysisModeChange={handleAnalysisModeChange}
          selectedAnalysisMode={editor.selectedAnalysisMode}
          detectedMode={editor.detectedMode}
          recommendedMode={editor.recommendedMode}
          effectiveMode={editor.effectiveMode}
          classification={editor.classification}
          onResetToAutoMode={handleResetToAutoMode}
          acFrequencyHz={editor.circuit.analysis.ac_frequency_hz}
          onAcFrequencyChange={editor.setCommonAcFrequency}
          transientGrid={{
            t_stop_s: editor.circuit.analysis.t_stop_s,
            t_step_s: editor.circuit.analysis.t_step_s,
          }}
          onTransientGridChange={({ t_stop_s, t_step_s }) => {
            editor.setTransientTimeGrid(t_stop_s, t_step_s);
          }}
          onResetTransientGrid={editor.resetTransientTimeGrid}
          onSnapTransientGrid={editor.snapTransientTimeGridToIntegerStep}
          canSimulate={simulation.canSimulate}
          isSimulating={simulation.isSimulating}
          isValidating={simulation.isValidating}
          simulationDisabledReason={simulation.disabledReason}
          onRunSimulation={() => {
            void simulation.runSimulation();
          }}
          onOpenComponentBrowser={() => setIsComponentBrowserOpen(true)}
          isManipulating={canvasManipulation.isManipulating}
          isSidebarCollapsed={effectiveSidebarCollapsed}
          onToggleSidebar={handleToggleSidebar}
          activePreset={preferences.activePreset}
          onSelectPreset={handleSelectPreset}
          onOpenHelp={() => setIsHelpOpen(true)}
          onOpenWaveformStudio={() => {
            setIsWaveformStudioOpen(true);
            setIsWaveformStudioMinimized(false);
          }}
          hasTransientResults={simulation.snapshot?.mode === "transient"}
        />
      </header>

      <aside
        id="workspace-sidebar"
        style={{
          gridArea: "sidebar",
          width: effectiveSidebarWidth,
          display: effectiveSidebarCollapsed ? "none" : "flex",
        }}
        className="relative h-full flex flex-row overflow-hidden"
      >
        <div className="flex-1 h-full min-w-0 overflow-hidden">
          <WorkspaceSidebar
            placedComponents={editor.circuit.components}
            junctions={editor.circuit.junctions}
            connections={editor.circuit.connections}
            groups={editor.groups}
            selectedComponentId={editor.selectedComponentId}
            selectedNodeIds={editor.selectedNodeIds as Set<string>}
            selectedEdgeIds={editor.selectedEdgeIds as Set<string>}
            selectedGroupId={editor.selectedGroupId}
            onSelectPlacedComponent={(id, shiftKey) => {
              if (shiftKey) {
                const next = new Set(editor.selectedNodeIds);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                editor.setSelectedNodeIds(next);
              } else {
                handleSelectPlacedComponent(id);
              }
            }}
            onSelectJunction={(id, shiftKey) => {
              if (shiftKey) {
                const next = new Set(editor.selectedNodeIds);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                editor.setSelectedNodeIds(next);
              } else {
                editor.setSelectedNodeIds(new Set([id]));
                editor.setSelectedEdgeIds(new Set());
              }
            }}
            onSelectConnection={(id, shiftKey) => {
              if (shiftKey) {
                const next = new Set(editor.selectedEdgeIds);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                editor.setSelectedEdgeIds(next);
              } else {
                editor.setSelectedConnectionId(id);
              }
            }}
            onSelectGroup={(groupId) => {
              editor.selectGroup(groupId);
            }}
            isCollapsed={effectiveSidebarCollapsed}
            onToggleCollapse={handleToggleSidebar}
            onOpenComponentBrowser={() => setIsComponentBrowserOpen(true)}
          />
        </div>
        {!effectiveSidebarCollapsed && (
          <PanelSplitter
            width={preferences.sidebarWidth}
            minWidth={SIDEBAR_MIN_WIDTH}
            maxWidth={SIDEBAR_MAX_WIDTH}
            onResize={handleSidebarResize}
          />
        )}
      </aside>

      <div
        id="workspace-canvas"
        style={{ gridArea: "canvas" }}
        className="relative w-full h-full min-w-0 overflow-hidden"
      >
        <CircuitCanvas
          ref={canvasRef}
          onContextMenuChange={setIsContextMenuOpen}
          circuit={editor.circuit}
          agentDiff={agent.previewDiff}
          routingMap={routing.routingMap}
          unroutableConnectionIds={routing.unroutableConnectionIds}
          onActiveManipulationChange={setCanvasManipulation}
          selectedCatalogItem={selectedCatalogItem}
          selectedComponentId={editor.selectedComponentId}
          selectedJunctionId={editor.selectedJunctionId}
          selectedConnectionId={editor.selectedConnectionId}
          selectedNodeIds={editor.selectedNodeIds}
          selectedEdgeIds={editor.selectedEdgeIds}
          selectedParams={currentParams}
          activePlacementItem={activePlacementItem}
          placementRotation={placementRotation}
          onSetPlacementRotation={setPlacementRotation}
          onClearPlacementMode={() => {
            setActivePlacementItem(null);
            setPlacementRotation(0);
          }}
          onSetPlacementItem={(item) => {
            setActivePlacementItem(item);
            setPlacementRotation(0);
          }}
          smartAssistanceEnabled={preferences.smartAssistanceEnabled}
          isPropertiesOpen={isPropertiesOpen}
          onCloseProperties={() => {
            setIsPropertiesOpen(false);
          }}
          onOpenProperties={() => {
            setIsPropertiesOpen(true);
          }}
          onSelectNode={(id) => {
            editor.setSelectedComponentId(id);
            if (id) {
              setActivePlacementItem(null);
            } else {
              setIsPropertiesOpen(false);
            }
          }}
          onSelectEdge={(id) => {
            editor.setSelectedConnectionId(id);
            if (id) {
              setIsPropertiesOpen(false);
              setActivePlacementItem(null);
            }
          }}
          onSelectNodes={editor.setSelectedNodeIds}
          onSelectEdges={editor.setSelectedEdgeIds}
          onSelectAll={editor.selectAll}
          onCopySelection={editor.copySelection}
          onPasteClipboard={editor.pasteClipboard}
          canPaste={editor.canPaste}
          onPlaceComponent={editor.placeComponent}
          onPlaceGroundAttached={editor.placeGroundAttached}
          onSplitWireAndConnect={editor.splitWireAndConnect}
          onAddJunction={editor.addJunction}
          onMoveComponent={editor.moveComponent}
          onMoveJunction={editor.moveJunction}
          onRotateComponent={editor.rotateComponent}
          onConnectEndpoints={editor.connectEndpoints}
          onUpdateWireWaypoints={editor.updateWireWaypoints}
          onDeleteComponent={editor.deleteComponent}
          onDeleteJunction={editor.deleteJunction}
          onDeleteConnection={editor.deleteConnection}
          onDeleteSelected={editor.deleteSelectedElements}
          onInsertJunctionOnWire={editor.insertJunctionOnWire}
          onUpdateParams={(params) => {
            if (selectedInstance) {
              editor.updateComponentParams(selectedInstance.id, params);
            }
          }}
          onClearSelectedComponent={() => {
            editor.setSelectedComponentId(null);
            setIsPropertiesOpen(false);
          }}
          canUndo={editor.canUndo}
          canRedo={editor.canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          collaborators={collaboration.collaborators}
          onPointerMoveFlow={collaboration.broadcastCursor}
          onSelectionChangeFlow={collaboration.broadcastSelection}
          onCreateGroup={editor.createGroup}
          onUngroup={(groupId) => {
            const targetId = groupId || editor.selectedGroupId;
            if (targetId) {
              editor.ungroup(targetId);
            }
          }}
        />
      </div>

      <aside
        id="workspace-inspector"
        style={{
          gridArea: "inspector",
          width: effectiveInspectorWidth,
          display: effectiveInspectorCollapsed ? "none" : "flex",
        }}
        className="relative h-full flex flex-row overflow-hidden"
      >
        {!effectiveInspectorCollapsed && (
          <PanelSplitter
            id="inspector-splitter"
            ariaLabel="Inspector Resize Handle"
            ariaControls="workspace-inspector"
            width={preferences.inspectorWidth}
            minWidth={INSPECTOR_MIN_WIDTH}
            maxWidth={INSPECTOR_MAX_WIDTH}
            onResize={handleInspectorResize}
          />
        )}
        <div className="flex-1 h-full min-w-0 overflow-hidden">
          <ContextualInspector
            selectedComponent={selectedInstance}
            selectedJunction={
              editor.selectedJunctionId
                ? editor.circuit.junctions.find((j) => j.id === editor.selectedJunctionId) ?? null
                : null
            }
            selectedConnection={
              editor.selectedConnectionId
                ? editor.circuit.connections.find((c) => c.id === editor.selectedConnectionId) ?? null
                : null
            }
            selectedGroup={
              editor.selectedGroupId
                ? editor.groups.find((g) => g.id === editor.selectedGroupId) ?? null
                : null
            }
            selectedNodeIds={editor.selectedNodeIds as Set<string>}
            selectedEdgeIds={editor.selectedEdgeIds as Set<string>}
            allComponents={editor.circuit.components}
            allJunctions={editor.circuit.junctions}
            allConnections={editor.circuit.connections}
            allGroups={editor.groups}
            currentParams={currentParams}
            isPropertiesOpen={isPropertiesOpen}
            onUpdateParams={(params) => {
              if (selectedInstance) {
                editor.updateComponentParams(selectedInstance.id, params);
              }
            }}
            onCreateGroup={editor.createGroup}
            onUngroup={editor.ungroup}
            onRenameGroup={editor.renameGroup}
            onRemoveFromGroup={editor.removeFromGroup}
            onDeleteSelected={() => {
              editor.deleteSelectedElements(
                new Set(editor.selectedNodeIds),
                new Set(editor.selectedEdgeIds),
              );
            }}
            onClose={() => {
              setIsPropertiesOpen(false);
            }}
          />
        </div>
      </aside>

      <section
        id="workspace-dock"
        style={{ gridArea: "dock" }}
        className={
          isBottomDock
            ? "w-full shrink-0 relative flex flex-col"
            : "h-full shrink-0 relative flex flex-row"
        }
      >
        {!preferences.isDockCollapsed && (
          <DockSplitter
            orientation={isBottomDock ? "horizontal" : "vertical"}
            size={isBottomDock ? preferences.dockHeight : preferences.dockWidth}
            minSize={isBottomDock ? DOCK_MIN_HEIGHT : DOCK_MIN_WIDTH}
            maxSize={isBottomDock ? DOCK_MAX_HEIGHT : DOCK_MAX_WIDTH}
            onResize={handleDockResize}
          />
        )}
        <ResultsDock
          key="results-dock-singleton"
          simulation={simulation}
          circuit={editor.circuit}
          dockPosition="bottom"
          isCollapsed={preferences.isDockCollapsed}
          onToggleCollapse={handleToggleDockCollapse}
          dockHeight={preferences.dockHeight}
          dockWidth={preferences.dockWidth}
        />
      </section>

      {/* AI Circuit Assistant Drawer in Grid */}
      {agent.isOpen && (
        <aside
          id="workspace-agent"
          style={{ gridArea: "agent" }}
          className="h-full w-full overflow-hidden border-l border-[var(--color-border-subtle)] bg-[var(--color-surface)] shadow-lg z-20"
        >
          <AgentPanel agent={agent} onClose={() => agent.setIsOpen(false)} />
        </aside>
      )}

      <ComponentBrowserModal
        isOpen={isComponentBrowserOpen}
        onClose={() => setIsComponentBrowserOpen(false)}
        onSelectComponent={handleSelectFromBrowser}
        activePlacementItemId={activePlacementItem?.id}
      />

      <KeyboardHelpPanel
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
      />

      <WaveformStudioModal
        isOpen={isWaveformStudioOpen}
        onClose={() => setIsWaveformStudioOpen(false)}
        isMinimized={isWaveformStudioMinimized}
        onToggleMinimize={() => setIsWaveformStudioMinimized((prev) => !prev)}
        simulation={simulation}
        circuit={editor.circuit}
      />

      <RevisionConflictModal
        open={Boolean(conflictDetails)}
        conflictDetails={conflictDetails}
        canReplaceRemote={currentProjectDoc?.sync?.effectiveRole !== "viewer"}
        onFork={async () => {
          if (!currentProjectDoc) return;
          // Note: pass undefined for workspaceId so fork targets the current user's default/owned workspace,
          // rather than attempting to write to the host's workspace where the user is only an invited collaborator.
          const forked = await resolveConflictFork(
            currentProjectDoc,
            undefined
          );
          setConflictDetails(null);
          setCurrentProjectDoc(forked);
          editor.loadProject(forked.circuit, forked.presentation.groups, undefined, "initial");
        }}
        onLoadRemote={async () => {
          if (!conflictDetails) return;
          const loaded = await resolveConflictLoadRemote(
            conflictDetails.remoteDoc
          );
          setConflictDetails(null);
          setCurrentProjectDoc(loaded);
          editor.loadProject(loaded.circuit, loaded.presentation.groups, undefined, "remote");
        }}
        onReplaceRemote={async () => {
          if (!currentProjectDoc) return;
          const replaced = await resolveConflictReplaceRemote(
            currentProjectDoc
          );
          setConflictDetails(null);
          setCurrentProjectDoc(replaced);
          editor.loadProject(replaced.circuit, replaced.presentation.groups, undefined, "local");
        }}
        onCancel={() => setConflictDetails(null)}
      />
    </div>

    <AuthModal
      open={isAuthModalOpen}
      initialMode={authInitialMode}
      onClose={() => setIsAuthModalOpen(false)}
      onSuccess={() => {
        setIsAuthModalOpen(false);
      }}
    />

    <ClaimProjectsModal
      open={isClaimModalOpen}
      onClose={() => setIsClaimModalOpen(false)}
      onClaimSuccess={() => {
        setIsClaimModalOpen(false);
      }}
    />

    <ShareProjectModal
      open={isShareModalOpen}
      projectDoc={currentProjectDoc || createEmptyProjectDocument(editor.circuit)}
      onClose={() => setIsShareModalOpen(false)}
      onProjectUpdated={(updatedDoc) => {
        setCurrentProjectDoc(updatedDoc);
        void saveActiveProject(updatedDoc);
      }}
    />

    <InvitationAcceptModal
      open={isInviteModalOpen}
      token={pendingInviteToken}
      preview={invitationPreview}
      onAccepted={async (targetProjectId) => {
        setIsInviteModalOpen(false);
        setPendingInviteToken(null);
        setInvitationPreview(null);
        if (targetProjectId) {
          try {
            const loaded = await openRemoteProject(targetProjectId, editor.circuit);
            setCurrentProjectDoc(loaded);
            editor.loadProject(loaded.circuit, loaded.presentation.groups, undefined, "remote");
            void saveActiveProject(loaded);
            navigate("editor");
          } catch (err) {
            console.error("Failed to open invited project:", err);
          }
        }
      }}
      onCancel={() => {
        setIsInviteModalOpen(false);
        setPendingInviteToken(null);
        setInvitationPreview(null);
      }}
    />
  </>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <ReactFlowProvider>
        <WorkspaceApp />
      </ReactFlowProvider>
    </ThemeProvider>
  );
}
