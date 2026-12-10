import React, { useEffect, useRef, useState } from "react";
import {
  LAYOUT_PRESETS,
  LayoutPresetId,
} from "../../utils/workspacePreferences";
import { Tooltip } from "../ui/Tooltip";

export interface LayoutPresetsDropdownProps {
  activePreset: LayoutPresetId | "custom";
  onSelectPreset: (presetId: LayoutPresetId) => void;
  className?: string;
}

const PRESET_ORDER: LayoutPresetId[] = [
  "split_workspace",
  "design_focus",
  "component_focus",
  "simulation_focus",
];

export const LayoutPresetsDropdown: React.FC<LayoutPresetsDropdownProps> = ({
  activePreset,
  onSelectPreset,
  className = "",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handlePointerDownOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener("mousedown", handlePointerDownOutside);
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handlePointerDownOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const activeLabel =
    activePreset === "custom"
      ? "Custom Layout"
      : LAYOUT_PRESETS[activePreset]?.label ?? "Layout";

  return (
    <div ref={dropdownRef} className={`relative inline-block text-left ${className}`}>
      <Tooltip
        content="Workspace Layout Presets"
        subtitle="Quickly arrange sidebar, canvas, and results dock"
      >
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          data-testid="layout-presets-trigger"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={`Layout Presets: Current is ${activeLabel}`}
          className="flex items-center gap-1.5 h-8 px-2.5 rounded-[var(--radius-control)] border text-[12px] font-medium transition-colors select-none cb-interactive-surface"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        >
          {/* Layout Icon */}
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
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="3" y1="9" x2="21" y2="9" />
            <line x1="9" y1="21" x2="9" y2="9" />
          </svg>
          <span className="hidden xl:inline">{activeLabel}</span>
          <svg
            className={`w-3 h-3 text-[var(--text-muted)] transition-transform duration-150 ${
              isOpen ? "rotate-180" : "rotate-0"
            }`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </Tooltip>

      {isOpen && (
        <div
          role="menu"
          aria-orientation="vertical"
          aria-label="Workspace Layout Options"
          data-testid="layout-presets-menu"
          className="absolute right-0 mt-1 w-64 rounded-[var(--radius-panel)] border shadow-xl z-50 p-1.5 space-y-1 select-none animate-in fade-in zoom-in-95 duration-100"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
          }}
        >
          <div className="px-2 py-1 text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
            Workspace Layout
          </div>

          {PRESET_ORDER.map((presetId) => {
            const preset = LAYOUT_PRESETS[presetId];
            const isSelected = activePreset === presetId;

            return (
              <button
                key={presetId}
                role="menuitem"
                data-testid={`preset-option-${presetId}`}
                onClick={() => {
                  onSelectPreset(presetId);
                  setIsOpen(false);
                }}
                className={`w-full text-left px-2.5 py-2 rounded-[var(--radius-control)] flex items-start gap-2.5 transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-[var(--accent-muted)]/20 border border-[var(--accent-primary)]/40 text-[var(--text-primary)]"
                    : "hover:bg-[var(--bg-main)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {/* Visual miniature wireframe preview */}
                <div
                  className="w-8 h-7 rounded border shrink-0 flex flex-col p-0.5 gap-0.5"
                  style={{
                    borderColor: isSelected
                      ? "var(--accent-primary)"
                      : "var(--border-subtle)",
                    backgroundColor: "var(--bg-inset)",
                  }}
                >
                  {/* Top toolbar representation */}
                  <div className="w-full h-1 bg-[var(--text-muted)]/40 rounded-[1px]" />
                  <div className="w-full flex-1 flex gap-0.5 min-h-0">
                    {/* Sidebar */}
                    {(presetId === "split_workspace" || presetId === "component_focus") && (
                      <div
                        className={`h-full rounded-[1px] ${
                          presetId === "component_focus" ? "w-3" : "w-2"
                        }`}
                        style={{
                          backgroundColor: isSelected
                            ? "var(--accent-primary)"
                            : "var(--text-muted)",
                          opacity: 0.7,
                        }}
                      />
                    )}
                    {/* Canvas & Dock */}
                    <div className="flex-1 h-full flex flex-col gap-0.5">
                      <div className="w-full flex-1 bg-[var(--text-muted)]/20 rounded-[1px]" />
                      {(presetId === "split_workspace" || presetId === "simulation_focus") && (
                        <div
                          className={`w-full rounded-[1px] ${
                            presetId === "simulation_focus" ? "h-2.5" : "h-1.5"
                          }`}
                          style={{
                            backgroundColor: isSelected
                              ? "var(--accent-primary)"
                              : "var(--text-muted)",
                            opacity: 0.7,
                          }}
                        />
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{preset.label}</span>
                    {isSelected && (
                      <svg
                        className="w-3.5 h-3.5 text-[var(--accent-primary)]"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </div>
                  <p className="text-[10.5px] text-[var(--text-muted)] leading-tight mt-0.5">
                    {preset.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
