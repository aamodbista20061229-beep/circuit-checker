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
        content="Workspace Layout"
        subtitle={`Current: ${activeLabel}`}
      >
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          data-testid="layout-presets-trigger"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={`Layout Presets: Current is ${activeLabel}`}
          className="flex items-center justify-center w-7 h-7 rounded-[var(--radius-control)] border text-[11px] transition-colors select-none cb-interactive-surface"
          style={{
            backgroundColor: isOpen ? "var(--bg-elevated)" : "transparent",
            borderColor: isOpen ? "var(--border-strong)" : "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        >
          {/* Minimal VS Codium / Figma layout icon */}
          <svg
            className="w-3.5 h-3.5"
            style={{ color: "var(--text-secondary)" }}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="9" y1="3" x2="9" y2="21" />
            <line x1="16" y1="3" x2="16" y2="21" />
          </svg>
        </button>
      </Tooltip>

      {isOpen && (
        <div
          role="menu"
          aria-orientation="vertical"
          aria-label="Workspace Layout Options"
          data-testid="layout-presets-menu"
          data-popover="layout-presets-popover"
          className="absolute right-0 mt-1 w-60 rounded-[var(--radius-panel)] border shadow-xl z-50 p-1.5 space-y-1 select-none animate-in fade-in zoom-in-95 duration-100"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
          }}
        >
          <div className="px-2 py-1 text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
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
                className={`w-full text-left px-2 py-1.5 rounded-[var(--radius-control)] flex items-center gap-2.5 transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-[var(--accent-muted)]/20 border border-[var(--accent-primary)]/40 text-[var(--text-primary)]"
                    : "hover:bg-[var(--bg-main)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent"
                }`}
              >
                {/* Visual miniature wireframe preview */}
                <div
                  className="w-7 h-5 rounded border shrink-0 flex flex-col p-0.5 gap-0.5"
                  style={{
                    borderColor: isSelected
                      ? "var(--accent-primary)"
                      : "var(--border-subtle)",
                    backgroundColor: "var(--bg-inset)",
                  }}
                >
                  <div className="w-full flex-1 flex gap-0.5 min-h-0">
                    {(presetId === "split_workspace" || presetId === "component_focus") && (
                      <div
                        className={`h-full rounded-[1px] ${
                          presetId === "component_focus" ? "w-2.5" : "w-1.5"
                        }`}
                        style={{
                          backgroundColor: isSelected
                            ? "var(--accent-primary)"
                            : "var(--text-muted)",
                          opacity: 0.7,
                        }}
                      />
                    )}
                    <div
                      className="flex-1 h-full rounded-[1px]"
                      style={{
                        backgroundColor: "var(--bg-elevated)",
                        border: "1px dashed var(--border-subtle)",
                      }}
                    />
                    {(presetId === "split_workspace" || presetId === "simulation_focus") && (
                      <div
                        className={`h-full rounded-[1px] ${
                          presetId === "simulation_focus" ? "w-2.5" : "w-1.5"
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

                <div className="flex-1 min-w-0">
                  <div className="text-[11px] font-medium leading-tight truncate">
                    {preset?.label ?? presetId}
                  </div>
                  <div className="text-[9.5px] text-[var(--text-muted)] truncate">
                    {presetId === "split_workspace" && "Balanced 3-column view"}
                    {presetId === "design_focus" && "Maximized schematic canvas"}
                    {presetId === "component_focus" && "Expanded component sidebar"}
                    {presetId === "simulation_focus" && "Focus on inspection & results"}
                  </div>
                </div>

                {isSelected && (
                  <svg
                    className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
