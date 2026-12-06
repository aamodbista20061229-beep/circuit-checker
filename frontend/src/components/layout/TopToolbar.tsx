import React, { useEffect, useState } from "react";
import { AnalysisMode } from "../../types/workspace";
import { useTheme } from "../../context/ThemeContext";
import { Tooltip } from "../ui/Tooltip";
import { LivingLogo } from "./LivingLogo";

interface TopToolbarProps {
  analysisMode: AnalysisMode;
  onAnalysisModeChange: (mode: AnalysisMode) => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  analysisMode,
  onAnalysisModeChange,
}) => {
  const { theme, toggleTheme } = useTheme();
  const [backendHealthy, setBackendHealthy] = useState<boolean | null>(null);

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

      {/* Center Section: Analysis Mode Selector & Primary Simulation Action */}
      <div className="flex items-center gap-2">
        <div
          role="group"
          aria-label="Analysis Mode"
          className="flex items-center p-0.5 border text-xs font-medium"
          style={{
            borderRadius: "var(--radius-card)",
            backgroundColor: "var(--bg-inset)",
            borderColor: "var(--border-subtle)",
          }}
        >
          {(["DC", "AC", "Transient"] as AnalysisMode[]).map((mode) => {
            const isActive = analysisMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onAnalysisModeChange(mode)}
                aria-pressed={isActive}
                className={`relative px-2.5 sm:px-3 py-1 rounded-[var(--radius-control)] text-[12px] flex items-center gap-1.5 cb-focus-ring cursor-pointer ${
                  isActive
                    ? "font-semibold shadow-xs"
                    : "cb-ghost-btn font-medium"
                }`}
                style={
                  isActive
                    ? {
                        backgroundColor: "var(--bg-elevated)",
                        color: "var(--text-primary)",
                        boxShadow: "inset 0 0 0 1px var(--border-strong)",
                      }
                    : undefined
                }
              >
                {isActive && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  />
                )}
                <span>{mode}</span>
              </button>
            );
          })}
        </div>

        {/* Primary Simulation CTA (Disabled until solver integration phase) */}
        <Tooltip
          content="Run Simulation"
          shortcut="F5"
          subtitle="Available once components and solver are connected"
        >
          <button
            type="button"
            disabled
            className="flex items-center gap-1.5 h-[34px] px-3.5 rounded-[var(--radius-control)] text-[12px] font-semibold border cursor-not-allowed opacity-55 cb-focus-ring"
            style={{
              backgroundColor: "var(--accent-primary)",
              borderColor: "var(--accent-hover)",
              color: "var(--accent-contrast)",
            }}
          >
            <svg className="w-3.5 h-3.5 fill-current shrink-0" viewBox="0 0 24 24">
              <polygon points="6 4 20 12 6 20 6 4" />
            </svg>
            <span className="hidden sm:inline">Run Simulation</span>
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
