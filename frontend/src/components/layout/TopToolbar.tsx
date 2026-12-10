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
import { AnalysisModeDropdown } from "./AnalysisModeDropdown";
import { AcFrequencyInput } from "./AcFrequencyInput";
import { TransientGridControls } from "./TransientGridControls";
import { LayoutPresetsDropdown } from "./LayoutPresetsDropdown";
import { LayoutPresetId } from "../../utils/workspacePreferences";

export interface TopToolbarProps {
  analysisMode: AnalysisMode;
  onAnalysisModeChange: (mode: AnalysisMode) => void;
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
  smartAssistanceEnabled?: boolean;
  onToggleSmartAssistance?: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  analysisMode,
  onAnalysisModeChange,
  selectedAnalysisMode,
  detectedMode,
  recommendedMode,
  effectiveMode,
  classification,
  onResetToAutoMode,
  acFrequencyHz,
  onAcFrequencyChange,
  transientGrid,
  onTransientGridChange,
  onResetTransientGrid,
  onSnapTransientGrid,
  onRunSimulation,
  onOpenComponentBrowser,
  isSimulating = false,
  isValidating = false,
  canSimulate = false,
  isManipulating = false,
  simulationDisabledReason,
  isSidebarCollapsed = false,
  onToggleSidebar,
  activePreset = "split_workspace",
  onSelectPreset,
  smartAssistanceEnabled = true,
  onToggleSmartAssistance,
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

      // Ignore key repeat to prevent duplicate executions
      if (e.repeat) return;

      // Ignore shortcut when active in text inputs, textareas, selects, or content-editable elements
      const target = e.target as HTMLElement | null;
      if (target && typeof target.getAttribute === "function") {
        const tagName = target.tagName ? target.tagName.toUpperCase() : "";
        const isEditable =
          tagName === "INPUT" ||
          tagName === "TEXTAREA" ||
          tagName === "SELECT" ||
          Boolean(target.isContentEditable) ||
          target.contentEditable === "true" ||
          target.getAttribute("contenteditable") === "true" ||
          target.getAttribute("contenteditable") === "" ||
          Boolean(target.closest?.("[contenteditable='true'], [contenteditable='']"));

        if (isEditable) {
          return;
        }
      }

      if (canSimulate && !isSimulating && onRunSimulation) {
        e.preventDefault();
        onRunSimulation();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canSimulate, isSimulating, onRunSimulation]);

  useEffect(() => {
    let isMounted = true;
    const checkHealth = async () => {
      try {
        const res = await fetch("/api/health");
        if (res.ok) {
          const data = await res.json();
          if (isMounted) setBackendHealthy(data.status === "ok");
        } else {
          if (isMounted) setBackendHealthy(false);
        }
      } catch {
        if (isMounted) setBackendHealthy(false);
      }
    };

    checkHealth();
    const interval = setInterval(checkHealth, 15000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  const healthColor =
    backendHealthy === true
      ? "var(--status-success)"
      : backendHealthy === false
      ? "var(--status-danger)"
      : "var(--status-warning)";

  const healthLabel =
    backendHealthy === true
      ? "Engine Ready"
      : backendHealthy === false
      ? "Offline"
      : "Connecting";

  return (
    <header
      className="w-full px-3.5 flex items-center justify-between border-b select-none shrink-0 z-30"
      style={{
        height: "var(--toolbar-height)",
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Left Section: Brand Identity, Document Title & Quick Actions */}
      <div className="flex items-center gap-3 min-w-0">
        {onToggleSidebar && (
          <Tooltip content={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}>
            <button
              type="button"
              onClick={onToggleSidebar}
              data-testid="toolbar-toggle-sidebar"
              aria-label={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              aria-expanded={!isSidebarCollapsed}
              className="w-8 h-8 flex items-center justify-center rounded-[var(--radius-control)] border cb-interactive-surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="9" y1="3" x2="9" y2="21" />
              </svg>
            </button>
          </Tooltip>
        )}

        <LivingLogo />

        <div
          className="h-4 w-px shrink-0"
          style={{ backgroundColor: "var(--border-subtle)" }}
        />

        {/* Document Name & Status Tag */}
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="text-[13px] font-medium truncate tracking-[-0.01em]"
            style={{ color: "var(--text-primary)" }}
          >
            Untitled Circuit
          </span>
          <span
            className="hidden sm:inline-flex items-center text-[10px] font-mono px-1.5 py-0.5 border shrink-0"
            style={{
              borderRadius: "var(--radius-control)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-muted)",
              backgroundColor: "var(--bg-elevated)",
            }}
          >
            Draft
          </span>
        </div>

        {/* Quick Project Actions (Disabled until editing/storage phases) */}
        <div className="hidden md:flex items-center gap-0.5 ml-1">
          <Tooltip
            content="Save Circuit"
            shortcut="Ctrl+S"
            subtitle="Available in upcoming storage tasks"
          >
            <button
              disabled
              className="w-8 h-8 flex items-center justify-center rounded-[var(--radius-control)] cb-ghost-btn"
              aria-label="Save Circuit"
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                <polyline points="17 21 17 13 7 13 7 21" />
                <polyline points="7 3 7 8 15 8" />
              </svg>
            </button>
          </Tooltip>

          <Tooltip
            content="Undo"
            shortcut="Ctrl+Z"
            subtitle="Available in upcoming circuit editing tasks"
          >
            <button
              disabled
              className="w-8 h-8 flex items-center justify-center rounded-[var(--radius-control)] cb-ghost-btn"
              aria-label="Undo"
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="1 4 1 10 7 10" />
                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
              </svg>
            </button>
          </Tooltip>

          <Tooltip
            content="Redo"
            shortcut="Ctrl+Y"
            subtitle="Available in upcoming circuit editing tasks"
          >
            <button
              disabled
              className="w-8 h-8 flex items-center justify-center rounded-[var(--radius-control)] cb-ghost-btn"
              aria-label="Redo"
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="23 4 23 10 17 10" />
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
              </svg>
            </button>
          </Tooltip>

          <Tooltip
            content="Export Circuit"
            subtitle="Available in upcoming export tasks"
          >
            <button
              disabled
              className="w-8 h-8 flex items-center justify-center rounded-[var(--radius-control)] cb-ghost-btn"
              aria-label="Export Circuit"
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Center Section: Primary Analysis & Simulation Action */}
      <div className="flex items-center gap-2">
        {/* Component Browser Modal Trigger */}
        <Tooltip
          content="Open Component Browser"
          shortcut="P / /"
          subtitle={isManipulating ? "Disabled during active canvas manipulation" : "Browse and place R, L, C, Sources, Ground"}
        >
          <button
            type="button"
            onClick={onOpenComponentBrowser}
            disabled={isManipulating}
            className="flex items-center gap-1.5 h-8 px-2.5 rounded-[var(--radius-control)] border text-[12px] font-medium transition-colors select-none cb-interactive-surface disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
            aria-label="Open Component Browser (P or /)"
            data-testid="toolbar-open-component-browser"
          >
            <svg
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: "var(--accent-primary)" }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
            </svg>
            <span className="hidden sm:inline">Components</span>
            <kbd
              className="hidden lg:inline-flex px-1 py-0.5 rounded text-[10px] font-mono border leading-none"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-muted)",
              }}
            >
              P
            </kbd>
          </button>
        </Tooltip>

        <AnalysisModeDropdown
          analysisMode={analysisMode}
          onAnalysisModeChange={onAnalysisModeChange}
          selectedAnalysisMode={selectedAnalysisMode}
          detectedMode={detectedMode}
          recommendedMode={recommendedMode}
          effectiveMode={effectiveMode}
          commonFrequencyHz={acFrequencyHz ?? classification?.commonFrequencyHz}
          onResetToAuto={onResetToAutoMode}
        />

        {(effectiveMode === "ac" || (effectiveMode === undefined && analysisMode === "AC")) && (
          <AcFrequencyInput
            frequencyHz={acFrequencyHz}
            onChange={onAcFrequencyChange}
            disabled={isSimulating}
          />
        )}

        {(effectiveMode === "transient" || (effectiveMode === undefined && analysisMode === "Transient")) && (
          <TransientGridControls
            tStopS={transientGrid?.t_stop_s}
            tStepS={transientGrid?.t_step_s}
            onGridChange={onTransientGridChange}
            onResetGrid={onResetTransientGrid}
            onSnapGrid={onSnapTransientGrid}
            recommendedGrid={classification?.transientGrid}
            samplingDiagnostics={classification?.samplingDiagnostics}
            disabled={isSimulating}
          />
        )}

        {(detectedMode === "mixed" || detectedMode === "multi_freq_ac") &&
          effectiveMode !== "transient" &&
          analysisMode !== "Transient" && (
            <div
              data-testid="toolbar-mode-recommendation-banner"
              className="hidden xl:flex items-center gap-1.5 px-2 py-1 rounded text-[11px] border"
              style={{
                backgroundColor: "rgba(59, 130, 246, 0.12)",
                borderColor: "rgba(59, 130, 246, 0.3)",
                color: "#93C5FD",
              }}
            >
              <span>
                {detectedMode === "mixed"
                  ? "Mixed DC/AC sources detected."
                  : "Conflicting AC frequencies."}
              </span>
              <button
                type="button"
                onClick={() => onAnalysisModeChange("Transient")}
                data-testid="toolbar-switch-to-transient-btn"
                className="font-semibold underline hover:text-white"
                style={{
                  background: "none",
                  border: "none",
                  color: "#60A5FA",
                  cursor: "pointer",
                  padding: "0 2px",
                }}
              >
                Use Transient
              </button>
            </div>
          )}

        {/* Primary Simulation CTA */}
        <Tooltip
          content={
            isValidating
              ? "Validation in Progress"
              : isSimulating
              ? "Simulation in Progress"
              : "Run Simulation"
          }
          shortcut={isSimulating ? undefined : "Ctrl+Enter"}
          subtitle={
            isValidating
              ? "Checking circuit topology and electrical rules..."
              : isSimulating
              ? "Solving circuit equations with MNA solver..."
              : !canSimulate
              ? simulationDisabledReason || "Available once components are placed"
              : "Execute numerical simulation"
          }
        >
          <button
            type="button"
            data-testid="run-simulation-button"
            disabled={!canSimulate || isSimulating}
            onClick={onRunSimulation}
            aria-label={
              isValidating
                ? "Validating circuit..."
                : isSimulating
                ? "Simulating circuit..."
                : !canSimulate && simulationDisabledReason
                ? `Run Simulation (Disabled: ${simulationDisabledReason})`
                : "Run Simulation"
            }
            aria-busy={isSimulating}
            className={`flex items-center gap-1.5 h-[34px] px-3.5 rounded-[var(--radius-control)] text-[12px] font-semibold border cb-focus-ring ${
              !canSimulate || isSimulating
                ? "cursor-not-allowed opacity-55"
                : "cursor-pointer opacity-100 hover:opacity-90 active:scale-[0.98]"
            }`}
            style={{
              backgroundColor: "var(--accent-primary)",
              borderColor: "var(--accent-hover)",
              color: "var(--accent-contrast)",
            }}
          >
            {isSimulating ? (
              <svg
                data-testid="simulation-spinner"
                className="w-3.5 h-3.5 animate-spin shrink-0"
                viewBox="0 0 24 24"
                fill="none"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="3"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
            ) : (
              <svg className="w-3.5 h-3.5 fill-current shrink-0" viewBox="0 0 24 24">
                <polygon points="6 4 20 12 6 20 6 4" />
              </svg>
            )}
            <span className="hidden sm:inline">
              {isValidating
                ? "Validating..."
                : isSimulating
                ? "Simulating..."
                : "Run Simulation"}
            </span>
          </button>
        </Tooltip>
      </div>

      {/* Right Section: AI Assistant, Engine Health Status & Theme Toggle */}
      <div className="flex items-center gap-2">
        <Tooltip
          content="AI Assistant"
          shortcut="Ctrl+K"
          subtitle="Available in upcoming AI integration tasks"
        >
          <button
            type="button"
            disabled
            className="hidden sm:flex items-center gap-1.5 h-[34px] px-3 rounded-[var(--radius-control)] text-[12px] font-medium border cb-interactive"
          >
            <svg
              className="w-3.5 h-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2a10 10 0 1 0 10 10H12V2z" />
              <path d="M12 12 2.1 12a10.1 10.1 0 0 0 9.9 10" />
              <path d="M12 12V2.1a10.1 10.1 0 0 1 10 9.9" />
            </svg>
            <span>Ask AI</span>
          </button>
        </Tooltip>

        {/* Backend Health Indicator */}
        <Tooltip
          content={
            backendHealthy === true
              ? "Backend API Connected"
              : backendHealthy === false
              ? "Backend Offline"
              : "Checking Backend..."
          }
          subtitle="GET /api/health"
        >
          <div
            className="flex items-center gap-1.5 h-[34px] px-2.5 rounded-[var(--radius-control)] text-[11px] font-mono border"
            style={{
              backgroundColor: "var(--bg-inset)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                backgroundColor: healthColor,
                boxShadow:
                  backendHealthy === true
                    ? "0 0 0 3px var(--status-success-muted)"
                    : "none",
              }}
            />
            <span className="hidden lg:inline text-[10px] tracking-tight">
              {healthLabel}
            </span>
          </div>
        </Tooltip>

        {/* Layout Presets Dropdown */}
        {onSelectPreset && (
          <LayoutPresetsDropdown
            activePreset={activePreset}
            onSelectPreset={onSelectPreset}
          />
        )}

        {/* Smart Assistance Toggle */}
        {onToggleSmartAssistance && (
          <Tooltip
            content={`Smart Assistance ${smartAssistanceEnabled ? "(ON)" : "(OFF)"}`}
            shortcut="Alt+S"
            subtitle="Visual alignment guides, snap indicators, and attachment hints. Core electrical routing and solver rules remain active."
          >
            <button
              type="button"
              onClick={onToggleSmartAssistance}
              data-testid="smart-assistance-toggle"
              aria-pressed={smartAssistanceEnabled}
              aria-label={`Smart Assistance ${smartAssistanceEnabled ? "Enabled" : "Disabled"} (Alt+S)`}
              className={`flex items-center gap-1.5 h-8 px-2.5 rounded-[var(--radius-control)] border text-[12px] font-medium transition-colors select-none cb-interactive-surface ${
                smartAssistanceEnabled
                  ? "border-[var(--accent-primary)]/50 bg-[var(--accent-muted)]/15 text-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <svg
                className="w-3.5 h-3.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
              </svg>
              <span className="hidden md:inline">Assist</span>
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  smartAssistanceEnabled ? "bg-emerald-400" : "bg-[var(--text-muted)]"
                }`}
              />
            </button>
          </Tooltip>
        )}

        {/* Theme Switcher Toggle */}
        <Tooltip
          content={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          subtitle={`Current: ${theme}`}
          position="bottom"
        >
          <button
            type="button"
            onClick={(e) => toggleTheme(e)}
            className="w-[34px] h-[34px] flex items-center justify-center rounded-[var(--radius-control)] border cb-interactive"
            aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          >
            {theme === "dark" ? (
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="4.5" />
                <line x1="12" y1="2" x2="12" y2="4" />
                <line x1="12" y1="20" x2="12" y2="22" />
                <line x1="4.93" y1="4.93" x2="6.34" y2="6.34" />
                <line x1="17.66" y1="17.66" x2="19.07" y2="19.07" />
                <line x1="2" y1="12" x2="4" y2="12" />
                <line x1="20" y1="12" x2="22" y2="12" />
                <line x1="4.93" y1="19.07" x2="6.34" y2="17.66" />
                <line x1="17.66" y1="6.34" x2="19.07" y2="4.93" />
              </svg>
            ) : (
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
        </Tooltip>
      </div>
    </header>
  );
};
