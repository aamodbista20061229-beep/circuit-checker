import React, { useState } from "react";
import type { ReferenceLine } from "./MultiPlotCanvas";
import { formatEngineering } from "../results/unitFormatting";

export interface ReferenceLinesPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  referenceLines: ReferenceLine[];
  onAddReferenceLine: (line: Omit<ReferenceLine, "id">) => void;
  onUpdateReferenceLine: (id: string, update: Partial<ReferenceLine>) => void;
  onDeleteReferenceLine: (id: string) => void;
  defaultUnit?: string;
  timeUnit?: string;
  hasSecondaryAxis?: boolean;
  primaryUnit?: string;
  secondaryUnit?: string;
}

const COLOR_PRESETS = [
  "#ec4899", // Pink
  "#f59e0b", // Amber
  "#38bdf8", // Sky Blue
  "#10b981", // Emerald
  "#a855f7", // Purple
  "#ef4444", // Red
  "#94a3b8", // Slate
];

export const ReferenceLinesPopover: React.FC<ReferenceLinesPopoverProps> = ({
  isOpen,
  onClose,
  referenceLines,
  onAddReferenceLine,
  onUpdateReferenceLine: _onUpdateReferenceLine,
  onDeleteReferenceLine,
  defaultUnit = "V",
  timeUnit = "s",
  hasSecondaryAxis = false,
  primaryUnit = defaultUnit,
  secondaryUnit = "A",
}) => {
  const [type, setType] = useState<"horizontal" | "vertical">("horizontal");
  const [axis, setAxis] = useState<"primary" | "secondary">("primary");
  const [valueStr, setValueStr] = useState("0");
  const [label, setLabel] = useState("");
  const [color, setColor] = useState(COLOR_PRESETS[0]);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(valueStr);
    if (isNaN(val) || !isFinite(val)) {
      setError("Please enter a valid finite number");
      return;
    }

    const effectiveUnit = type === "vertical"
      ? timeUnit
      : (hasSecondaryAxis && axis === "secondary" ? secondaryUnit : primaryUnit);

    const effectiveLabel = label.trim() || `${type === "horizontal" ? "Y" : "T"} = ${formatEngineering(val, effectiveUnit)}`;

    onAddReferenceLine({
      type,
      axis: type === "horizontal" ? axis : undefined,
      value: val,
      label: effectiveLabel,
      color,
    });

    // Reset form
    setValueStr("0");
    setLabel("");
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl p-4 flex flex-col gap-3.5"
        onClick={(e) => e.stopPropagation()}
        data-testid="reference-lines-dialog"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm">Reference Lines</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded font-mono text-[var(--accent-primary)] bg-[var(--accent-muted)]/30 border border-[var(--accent-primary)]/30">
              {referenceLines.length} active
            </span>
          </div>
          <button
            onClick={onClose}
            className="w-6 h-6 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors text-sm"
          >
            ✕
          </button>
        </div>

        {/* Existing Lines List */}
        {referenceLines.length > 0 && (
          <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto pr-1">
            <span className="text-[10px] uppercase font-semibold text-[var(--text-muted)] tracking-wider">
              Active Lines
            </span>
            <div className="divide-y divide-[var(--border-subtle)]/40 rounded border border-[var(--border-subtle)] bg-[var(--bg-inset)]">
              {referenceLines.map((ref) => (
                <div
                  key={ref.id}
                  className="flex items-center justify-between px-2.5 py-1.5 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: ref.color || "#ec4899" }}
                    />
                    <span className="font-medium truncate">{ref.label}</span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">
                      ({ref.type === "horizontal" ? "H" : "V"}: {ref.value})
                    </span>
                  </div>
                  <button
                    onClick={() => onDeleteReferenceLine(ref.id)}
                    className="text-[10px] text-[var(--text-muted)] hover:text-red-400 p-1 hover:bg-red-500/10 rounded transition-colors"
                    title="Delete reference line"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Add New Line Form */}
        <form onSubmit={handleAdd} className="flex flex-col gap-2.5">
          <span className="text-[10px] uppercase font-semibold text-[var(--text-muted)] tracking-wider">
            Add New Reference Line
          </span>

          {/* Orientation & Axis Tabs */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-[var(--text-muted)] block mb-1">Orientation</label>
              <div className="flex rounded bg-[var(--bg-inset)] p-0.5 border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setType("horizontal")}
                  className={`flex-1 py-1 rounded text-xs font-medium transition-colors ${
                    type === "horizontal"
                      ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] font-semibold"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Horizontal (Y)
                </button>
                <button
                  type="button"
                  onClick={() => setType("vertical")}
                  className={`flex-1 py-1 rounded text-xs font-medium transition-colors ${
                    type === "vertical"
                      ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] font-semibold"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Vertical (T)
                </button>
              </div>
            </div>

            {type === "horizontal" && hasSecondaryAxis && (
              <div>
                <label className="text-[10px] text-[var(--text-muted)] block mb-1">Target Axis</label>
                <div className="flex rounded bg-[var(--bg-inset)] p-0.5 border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={() => setAxis("primary")}
                    className={`flex-1 py-1 rounded text-xs font-medium transition-colors ${
                      axis === "primary"
                        ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] font-semibold"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Left ({primaryUnit})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAxis("secondary")}
                    className={`flex-1 py-1 rounded text-xs font-medium transition-colors ${
                      axis === "secondary"
                        ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] font-semibold"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Right ({secondaryUnit})
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Value and Label */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-[var(--text-muted)] block mb-1">
                Value ({type === "vertical" ? timeUnit : (hasSecondaryAxis && axis === "secondary" ? secondaryUnit : primaryUnit)})
              </label>
              <input
                type="text"
                value={valueStr}
                onChange={(e) => {
                  setValueStr(e.target.value);
                  setError(null);
                }}
                placeholder="e.g. 5, -2.5, 1e-3"
                className="w-full h-7 px-2 text-xs rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none font-mono"
              />
            </div>
            <div>
              <label className="text-[10px] text-[var(--text-muted)] block mb-1">
                Label (optional)
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Vcc, Trigger, 0V"
                className="w-full h-7 px-2 text-xs rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </div>
          </div>

          {/* Color Presets */}
          <div>
            <label className="text-[10px] text-[var(--text-muted)] block mb-1">Line Color</label>
            <div className="flex items-center gap-2">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-6 h-6 rounded-full transition-transform ${
                    color === c ? "scale-125 ring-2 ring-white/60" : "hover:scale-110"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          {error && <span className="text-xs text-red-400 font-medium">{error}</span>}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
            >
              Done
            </button>
            <button
              type="submit"
              className="px-3 py-1 rounded text-xs font-medium bg-[var(--accent-primary)] text-black font-semibold hover:opacity-90 transition-opacity"
            >
              + Add Line
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
