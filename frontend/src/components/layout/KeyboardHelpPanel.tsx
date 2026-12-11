import React, { useEffect, useMemo, useState } from "react";

export interface KeyboardHelpPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutItem {
  keys: string[];
  description: string;
}

interface ShortcutSection {
  title: string;
  items: ShortcutItem[];
}

const SHORTCUT_SECTIONS: ShortcutSection[] = [
  {
    title: "General Navigation",
    items: [
      { keys: ["V"], description: "Select / Transform Tool" },
      { keys: ["/"], description: "Open Component Browser" },
      { keys: ["L"], description: "Wire Tool" },
      { keys: ["H"], description: "Pan Tool (Drag Canvas)" },
      { keys: ["Ctrl/Cmd", "+ / -"], description: "Zoom In / Out" },
      { keys: ["Ctrl/Cmd", "0"], description: "Reset Zoom to 100%" },
      { keys: ["Ctrl/Cmd", "Z"], description: "Undo Action" },
      { keys: ["Ctrl/Cmd", "Y"], description: "Redo Action" },
    ],
  },
  {
    title: "Component Editing",
    items: [
      { keys: ["1 - 7", "0"], description: "Direct Component Placement (R, C, L, V, VAC, I, IAC, GND)" },
      { keys: ["R"], description: "Rotate Component (90° CW)" },
      { keys: ["Shift", "R"], description: "Rotate Component (90° CCW)" },
      { keys: ["Delete / Backspace"], description: "Delete Selected Elements" },
      { keys: ["Ctrl/Cmd", "C"], description: "Copy Selected Components" },
      { keys: ["Ctrl/Cmd", "V"], description: "Paste Copied Components" },
    ],
  },
  {
    title: "Wiring & Connectivity",
    items: [
      { keys: ["Click Terminal"], description: "Start Orthogonal Wire Route" },
      { keys: ["Click Target / Terminal"], description: "Complete Wire Connection" },
      { keys: ["Click Wire Segment"], description: "Insert Inline Junction" },
      { keys: ["Esc"], description: "Cancel Active Wire / Deselect" },
    ],
  },
  {
    title: "Selection & Groups",
    items: [
      { keys: ["Shift", "Click"], description: "Add / Remove from Selection" },
      { keys: ["Shift", "Drag"], description: "Marquee Box Multi-Select" },
      { keys: ["Ctrl/Cmd", "G"], description: "Group Selected Elements" },
      { keys: ["Ctrl/Cmd", "Shift", "G"], description: "Ungroup Selection" },
      { keys: ["Ctrl/Cmd", "A"], description: "Select Entire Circuit" },
    ],
  },
  {
    title: "Simulation & Results",
    items: [
      { keys: ["Ctrl/Cmd", "Enter"], description: "Run Automatic Circuit Simulation" },
      { keys: ["Esc"], description: "Close Floating Simulation Window" },
    ],
  },
  {
    title: "Global Shortcuts",
    items: [
      { keys: ["Ctrl/Cmd", "H"], description: "Toggle this Keyboard Help Reference" },
      { keys: ["Esc"], description: "Dismiss Modal / Popover / Tool" },
    ],
  },
];

export const KeyboardHelpPanel: React.FC<KeyboardHelpPanelProps> = ({ isOpen, onClose }) => {
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const filteredSections = useMemo(() => {
    if (!searchQuery.trim()) return SHORTCUT_SECTIONS;
    const query = searchQuery.toLowerCase();
    return SHORTCUT_SECTIONS.map((sec) => ({
      ...sec,
      items: sec.items.filter(
        (it) =>
          it.description.toLowerCase().includes(query) ||
          it.keys.some((k) => k.toLowerCase().includes(query))
      ),
    })).filter((sec) => sec.items.length > 0);
  }, [searchQuery]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts & Reference"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px] animate-in fade-in duration-100"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] rounded-[var(--radius-panel)] border shadow-2xl flex flex-col overflow-hidden select-none"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
          color: "var(--text-primary)",
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="h-10 px-4 border-b flex items-center justify-between shrink-0"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded flex items-center justify-center font-mono text-[11px] font-bold bg-[var(--accent-muted)]/20 text-[var(--accent-primary)] border border-[var(--accent-primary)]/30">
              ?
            </span>
            <h2 className="text-[12px] font-semibold text-[var(--text-primary)]">
              Keyboard Reference & Shortcuts
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Search shortcuts..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-6 px-2 text-[11px] rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent-primary)] w-40 font-mono text-[var(--text-primary)]"
              autoFocus
            />
            <button
              type="button"
              onClick={onClose}
              className="w-6 h-6 flex items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
              aria-label="Close Help Panel"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>

        {/* Shortcuts Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-[11px]">
          {filteredSections.length === 0 ? (
            <div className="p-8 text-center text-[var(--text-muted)]">
              No shortcuts matching "{searchQuery}"
            </div>
          ) : (
            filteredSections.map((sec) => (
              <div key={sec.title} className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)] border-b border-[var(--border-subtle)] pb-1">
                  {sec.title}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1">
                  {sec.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between py-1 px-1.5 rounded hover:bg-[var(--bg-elevated)] transition-colors"
                    >
                      <span className="text-[var(--text-secondary)] truncate mr-2">
                        {item.description}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.keys.map((k, kIdx) => (
                          <kbd
                            key={kIdx}
                            className="px-1.5 py-0.5 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] font-mono text-[10px] text-[var(--text-primary)] font-medium shadow-sm"
                          >
                            {k}
                          </kbd>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div
          className="h-8 px-4 border-t flex items-center justify-between text-[10px] text-[var(--text-muted)] shrink-0 bg-[var(--bg-inset)]/40"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <span>Press <kbd className="px-1 rounded bg-[var(--bg-inset)] border font-mono">Esc</kbd> or <kbd className="px-1 rounded bg-[var(--bg-inset)] border font-mono">Ctrl+H</kbd> to toggle</span>
          <span className="font-mono">Circuit Builder Desktop</span>
        </div>
      </div>
    </div>
  );
};
