import React, { useEffect, useState } from "react";
import { AnalysisMode } from "../../types/workspace";
import type { BackendAnalysisMode } from "../../types/circuit";
import type {
  DetectedAnalysisMode,
  RecommendedSolverMode,
  ClassificationResult,
} from "../../utils/analysisClassifier";
import type { SelectedAnalysisMode } from "../../hooks/useCircuitEditor";
import { useTheme } from "../../context/ThemeContext";
import { Tooltip } from "../ui/Tooltip";
import { LivingLogo } from "./LivingLogo";
import { LayoutPresetsDropdown } from "./LayoutPresetsDropdown";
import { LayoutPresetId } from "../../utils/workspacePreferences";
import { UserAccountMenu } from "../auth/UserAccountMenu";
import { CollaboratorAvatars } from "./CollaboratorAvatars";
import type { RemoteCollaborator } from "../../services/collaborationWsService";

export interface TopToolbarProps {
  analysisMode?: AnalysisMode;
  onAnalysisModeChange?: (mode: AnalysisMode) => void;
  selectedAnalysisMode?: SelectedAnalysisMode;
  detectedMode?: DetectedAnalysisMode;
  recommendedMode?: RecommendedSolverMode;
  effectiveMode?: BackendAnalysisMode;
  classification?: ClassificationResult;
  onResetToAutoMode?: () => void;
  acFrequencyHz?: number | null;
  onAcFrequencyChange?: (frequencyHz: number) => void;
  transientGrid?: { t_stop_s: number | null; t_step_s: number | null };
  onTransientGridChange?: (grid: { t_stop_s: number; t_step_s: number }) => void;
  onResetTransientGrid?: () => void;
  onSnapTransientGrid?: () => void;
  onRunSimulation?: () => void;
  onOpenComponentBrowser?: () => void;
  isSimulating?: boolean;
  isValidating?: boolean;
  canSimulate?: boolean;
  isManipulating?: boolean;
  simulationDisabledReason?: string;
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  activePreset?: LayoutPresetId | "custom";
  onSelectPreset?: (presetId: LayoutPresetId) => void;
  onOpenHelp?: () => void;
  onToggleResultsWindow?: () => void;
  hasResults?: boolean;
  onOpenWaveformStudio?: () => void;
  hasTransientResults?: boolean;
  effectiveRole?: "owner" | "editor" | "viewer" | "local";
  onOpenShareModal?: () => void;
  onToggleAgent?: () => void;
  isAgentOpen?: boolean;
  isAgentReviewPending?: boolean;
  onSessionReset?: () => void;
  collaborators?: RemoteCollaborator[];
  connectionStatus?: "disconnected" | "connecting" | "connected";
  onOpenAuthModal?: (mode?: "login" | "register") => void;
  onNavigateDashboard?: () => void;
  onNavigateLanding?: () => void;
  onOpenClaimModal?: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  onRunSimulation,
  onOpenComponentBrowser,
  isSimulating = false,
  isValidating = false,
  canSimulate = false,
  isManipulating = false,
  simulationDisabledReason,
  activePreset = "split_workspace",
  onSelectPreset,
  onOpenHelp,
  onOpenWaveformStudio,
  hasTransientResults = false,
  effectiveRole = "local",
  onOpenShareModal,
  onToggleAgent,
  isAgentOpen = false,
  isAgentReviewPending = false,
  onSessionReset,
  collaborators = [],
  connectionStatus = "connected",
  onOpenAuthModal,
  onNavigateDashboard,
  onNavigateLanding,
  onOpenClaimModal,
}) => {
  const { theme, toggleTheme } = useTheme();
  const [backendHealthy, setBackendHealthy] = useState<boolean | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isRunShortcut =
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key === "Enter";

      if (!isRunShortcut) return;
      if (e.repeat) return;

      const target = e.target as HTMLElement | null;
      if (target && typeof target.getAttribute === "function") {
        const tagName = target.tagName ? target.tagName.toUpperCase() : "";
        const isEditable =
          tagName === "INPUT" ||
          tagName === "TEXTAREA" ||
          tagName === "SELECT" ||
          target.isContentEditable ||
          target.getAttribute("contenteditable") === "true";
        if (isEditable) return;
      }

      if (canSimulate && !isSimulating && !isValidating && !isManipulating && onRunSimulation) {
        e.preventDefault();
        onRunSimulation();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canSimulate, isSimulating, isValidating, isManipulating, onRunSimulation]);

  useEffect(() => {
    let active = true;
    const checkBackend = async () => {
      try {
        const res = await fetch("http://localhost:8000/api/health", { method: "GET" });
        if (active) setBackendHealthy(res.ok);
      } catch {
        if (active) setBackendHealthy(false);
      }
    };
    checkBackend();
    const interval = setInterval(checkBackend, 30000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const runButtonTooltip = isSimulating
    ? "Simulation solving in progress..."
    : isValidating
    ? "Validating circuit connectivity..."
    : isManipulating
    ? "Canvas interaction in progress..."
    : !canSimulate
    ? simulationDisabledReason || "Circuit incomplete (add components, wires, and ground)"
    : "Run automatic circuit analysis (Ctrl/Cmd + Enter)";

  return (
    <header
      role="banner"
      aria-label="Application Toolbar"
      className="w-full h-9 px-2.5 flex items-center justify-between border-b select-none shrink-0 z-30"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-primary)",
      }}
    >
      {/* Left: Branding & Core Placement */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onNavigateLanding}
          className="flex items-center gap-1.5 pr-2 border-r border-[var(--border-subtle)] shrink-0 hover:opacity-85 transition-opacity text-left cursor-pointer"
          aria-label="Circuit Builder Home"
        >
          <LivingLogo size={18} />
          <span className="text-[12px] font-semibold tracking-tight text-[var(--text-primary)]">
            Circuit Builder
          </span>
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{
              backgroundColor:
                backendHealthy === true
                  ? "var(--status-success)"
                  : backendHealthy === false
                  ? "var(--status-danger)"
                  : "var(--status-warning)",
            }}
            title={
              backendHealthy === true
                ? "Backend engine connected"
                : backendHealthy === false
                ? "Backend engine offline"
                : "Checking backend status"
            }
          />
        </button>

        {/* Quick Component Browser Trigger */}
        {onOpenComponentBrowser && (
          <Tooltip content="Browse Components" shortcut="/" position="bottom">
            <button
              type="button"
              onClick={onOpenComponentBrowser}
              data-testid="toolbar-open-component-browser"
              className="flex items-center gap-1.5 h-6 px-2 rounded text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-inset)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              aria-label="Browse Components"
            >
              <svg className="w-3 h-3 text-[var(--accent-primary)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>Add Component</span>
              <kbd className="text-[9px] font-mono px-1 py-0.2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded text-[var(--text-muted)]">
                /
              </kbd>
            </button>
          </Tooltip>
        )}
      </div>

      {/* Center: Simplified Run Simulation (Single Primary Action) */}
      <div className="flex items-center gap-2">
        {/* ChatGPT Send-Button Style High-Contrast Run Simulation Button */}
        <Tooltip content={runButtonTooltip} shortcut="Ctrl+Enter" position="bottom">
          <button
            type="button"
            data-testid="run-simulation-button"
            onClick={onRunSimulation}
            disabled={!canSimulate || isSimulating || isValidating || isManipulating}
            aria-busy={isSimulating || isValidating}
            aria-label={
              !canSimulate
                ? `Run Simulation (Disabled: ${simulationDisabledReason || "Circuit incomplete"})`
                : isManipulating
                ? "Run Simulation (Disabled: Canvas interaction in progress)"
                : isValidating
                ? "Validating circuit..."
                : isSimulating
                ? "Simulating circuit..."
                : "Run Simulation"
            }
            className={`
              flex items-center gap-1.5 h-7 px-3 rounded-full text-[11px] font-medium transition-all select-none tracking-tight whitespace-nowrap
              ${
                isSimulating || isValidating
                  ? "bg-[var(--text-primary)] text-[var(--bg-main)] opacity-95 cursor-wait shadow-sm"
                  : canSimulate && !isManipulating
                  ? "bg-[var(--text-primary)] text-[var(--bg-main)] opacity-100 hover:opacity-90 active:scale-[0.97] shadow-sm cursor-pointer"
                  : "bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-muted)] cursor-not-allowed opacity-55"
              }
            `}
          >
            {isSimulating || isValidating ? (
              <>
                <svg data-testid="simulation-spinner" className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <circle cx="12" cy="12" r="10" strokeDasharray="32" strokeDashoffset="12" />
                </svg>
                <span>{isValidating ? "Validating..." : "Simulating..."}</span>
              </>
            ) : (
              <>
                <span className="w-3.5 h-3.5 flex items-center justify-center">
                  <svg className="w-3 h-3 fill-current ml-0.5" viewBox="0 0 24 24">
                    <polygon points="5 3 19 12 5 21 5 3" />
                  </svg>
                </span>
                <span className="font-semibold">Run Simulation</span>
              </>
            )}
          </button>
        </Tooltip>

        {/* Waveform Studio Single Entry Point */}
        {onOpenWaveformStudio && (
          <Tooltip
            content="Waveform Studio"
            position="bottom"
          >
            <button
              type="button"
              onClick={onOpenWaveformStudio}
              data-testid="toolbar-waveform-studio-btn"
              className={`px-2.5 h-7 flex items-center gap-1.5 rounded-md border transition-colors text-[11px] font-medium ${
                hasTransientResults
                  ? "border-[var(--accent-primary)]/60 bg-[var(--accent-muted)] text-[var(--accent-primary)] hover:bg-[var(--accent-muted)]/80"
                  : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] bg-[var(--bg-inset)]"
              }`}
              aria-label="Open Waveform Studio"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>
              <span>Waveform Studio</span>
            </button>
          </Tooltip>
        )}



        {/* Collaborator Avatars */}
        {collaborators.length > 0 && (
          <CollaboratorAvatars
            collaborators={collaborators}
            connectionStatus={connectionStatus}
          />
        )}

        {/* AI Circuit Assistant Button */}
        {onToggleAgent && (
          <Tooltip content="AI Circuit Assistant" position="bottom">
            <button
              type="button"
              onClick={onToggleAgent}
              data-testid="toolbar-agent-btn"
              className={`h-7 px-2.5 flex items-center gap-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                isAgentOpen
                  ? "border-indigo-500 bg-indigo-500/20 text-indigo-300"
                  : isAgentReviewPending
                  ? "border-emerald-500 bg-emerald-500/20 text-emerald-300 animate-pulse"
                  : "border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-indigo-500/60 hover:bg-indigo-500/10"
              }`}
              aria-label="Toggle AI Circuit Assistant"
            >
              <svg className="w-3.5 h-3.5 text-indigo-400" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2L14.4 7.6L20 10L14.4 12.4L12 18L9.6 12.4L4 10L9.6 7.6L12 2Z" />
              </svg>
              <span>AI Assistant</span>
              {isAgentReviewPending && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
          </Tooltip>
        )}

        {/* Share Project Button */}
        {onOpenShareModal && (
          <Tooltip content="Share project with collaborators" position="bottom">
            <button
              type="button"
              onClick={onOpenShareModal}
              data-testid="toolbar-share-btn"
              className="h-7 px-2 flex items-center gap-1.5 rounded border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)] transition-colors"
              aria-label="Share project"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
              </svg>
              <span>Share</span>
            </button>
          </Tooltip>
        )}

        {/* User Account Menu & Guest Identity */}
        <UserAccountMenu
          effectiveRole={effectiveRole}
          onOpenAuthModal={onOpenAuthModal}
          onNavigateDashboard={onNavigateDashboard}
          onNavigateEditor={() => {}}
          onOpenClaimModal={onOpenClaimModal}
          onSessionReset={onSessionReset}
        />

        {/* Workspace Layout Presets */}
        {onSelectPreset && (
          <LayoutPresetsDropdown
            activePreset={activePreset}
            onSelectPreset={onSelectPreset}
          />
        )}

        {/* Theme Toggle */}
        <Tooltip
          content={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
          position="bottom"
        >
          <button
            type="button"
            onClick={toggleTheme}
            data-testid="toolbar-theme-toggle"
            className="w-7 h-7 flex items-center justify-center rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
            aria-label={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
          >
            {theme === "dark" ? (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            ) : (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
        </Tooltip>
        {/* Help Panel Toggle */}
        {onOpenHelp && (
          <Tooltip content="Keyboard Shortcuts & Documentation" shortcut="Ctrl+H" position="bottom">
            <button
              type="button"
              onClick={onOpenHelp}
              data-testid="toolbar-help-btn"
              className="w-7 h-7 flex items-center justify-center rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
              aria-label="Keyboard Shortcuts and Documentation"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </button>
          </Tooltip>
        )}
      </div>
    </header>
  );
};
