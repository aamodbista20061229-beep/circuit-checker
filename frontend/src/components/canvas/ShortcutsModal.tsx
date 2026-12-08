import React, { useEffect } from "react";

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{ title: string; items: Array<[string, string]> }> = [
  {
    title: "Selection & Clipboard",
    items: [
      ["Ctrl/Cmd + C / X / V", "Copy / Cut / Paste"],
      ["Ctrl/Cmd + D", "Duplicate selection"],
      ["Shift + Click", "Add / remove from selection"],
      ["Esc", "Deselect / cancel"],
    ],
  },
  {
    title: "Editing & Transform",
    items: [
      ["E", "Edit component parameters"],
      ["R / Shift + R", "Rotate CW / CCW 90°"],
      ["F", "Flip / mirror 180°"],
      ["Arrow Keys", "Nudge 20px (Shift = 100px)"],
      ["Del / Backspace", "Delete selection"],
      ["Ctrl/Cmd + Z / Y", "Undo / Redo"],
    ],
  },
  {
    title: "Component Placement",
    items: [
      ["1", "Resistor (R)"],
      ["2", "Capacitor (C)"],
      ["3", "Inductor (L)"],
      ["4", "DC Voltage Source (V)"],
      ["5", "AC Voltage Source (VAC)"],
      ["6", "DC Current Source (I)"],
      ["7", "AC Current Source (IAC)"],
      ["0", "Reference Ground (GND)"],
    ],
  },
  {
    title: "Tools & View",
    items: [
      ["W / V / H", "Wire / Select / Pan tool"],
      ["G", "Toggle grid dots"],
      ["Ctrl/Cmd + + / - / 0", "Zoom in / out / reset"],
      ["Shift + 1", "Fit to screen"],
      ["?", "Show this shortcuts help"],
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-label="Keyboard Shortcuts"
        className="w-full max-w-lg rounded-xl border p-5 shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold">Keyboard Shortcuts</h2>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 text-xs rounded cb-ghost-btn"
          >
            Esc
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {SHORTCUT_GROUPS.map((g) => (
            <div key={g.title}>
              <h3
                className="text-[11px] font-semibold uppercase tracking-wider mb-2"
                style={{ color: "var(--text-muted)" }}
              >
                {g.title}
              </h3>
              <ul className="space-y-1.5">
                {g.items.map(([key, desc]) => (
                  <li key={key} className="flex items-center justify-between gap-2 text-xs">
                    <span style={{ color: "var(--text-secondary)" }}>{desc}</span>
                    <kbd
                      className="px-1.5 py-0.5 rounded font-mono text-[10.5px] border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      {key}
                    </kbd>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
