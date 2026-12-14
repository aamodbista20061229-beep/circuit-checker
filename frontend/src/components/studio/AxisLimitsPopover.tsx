import React, { useState } from "react";

export interface AxisLimitsPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  plotTitle: string;
  primaryUnit: string;
  currentPrimaryLimits: { min: number; max: number } | null;
  autoPrimaryLimits: { min: number; max: number };
  onApplyPrimaryLimits: (limits: { min: number; max: number } | null) => void;
  hasSecondaryAxis?: boolean;
  secondaryUnit?: string;
  currentSecondaryLimits?: { min: number; max: number } | null;
  autoSecondaryLimits?: { min: number; max: number };
  onApplySecondaryLimits?: (limits: { min: number; max: number } | null) => void;
  scaleMode: "linear" | "log";
  onToggleScaleMode: (mode: "linear" | "log") => void;
}

export const AxisLimitsPopover: React.FC<AxisLimitsPopoverProps> = ({
  isOpen,
  onClose,
  plotTitle,
  primaryUnit,
  currentPrimaryLimits,
  autoPrimaryLimits,
  onApplyPrimaryLimits,
  hasSecondaryAxis = false,
  secondaryUnit = "",
  currentSecondaryLimits = null,
  autoSecondaryLimits = { min: -1, max: 1 },
  onApplySecondaryLimits,
  scaleMode,
  onToggleScaleMode,
}) => {
  const [primaryAuto, setPrimaryAuto] = useState(!currentPrimaryLimits);
  const [primaryMinStr, setPrimaryMinStr] = useState(
    currentPrimaryLimits ? currentPrimaryLimits.min.toString() : autoPrimaryLimits.min.toFixed(3)
  );
  const [primaryMaxStr, setPrimaryMaxStr] = useState(
    currentPrimaryLimits ? currentPrimaryLimits.max.toString() : autoPrimaryLimits.max.toFixed(3)
  );

  const [secondaryAuto, setSecondaryAuto] = useState(!currentSecondaryLimits);
  const [secondaryMinStr, setSecondaryMinStr] = useState(
    currentSecondaryLimits ? currentSecondaryLimits.min.toString() : autoSecondaryLimits.min.toFixed(3)
  );
  const [secondaryMaxStr, setSecondaryMaxStr] = useState(
    currentSecondaryLimits ? currentSecondaryLimits.max.toString() : autoSecondaryLimits.max.toFixed(3)
  );

  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Primary
    if (primaryAuto) {
      onApplyPrimaryLimits(null);
    } else {
      const min = parseFloat(primaryMinStr);
      const max = parseFloat(primaryMaxStr);
      if (isNaN(min) || isNaN(max)) {
        setError("Primary axis limits must be valid numbers");
        return;
      }
      if (min >= max) {
        setError("Primary Axis Minimum must be strictly less than Maximum");
        return;
      }
      onApplyPrimaryLimits({ min, max });
    }

    // Secondary
    if (hasSecondaryAxis && onApplySecondaryLimits) {
      if (secondaryAuto) {
        onApplySecondaryLimits(null);
      } else {
        const sMin = parseFloat(secondaryMinStr);
        const sMax = parseFloat(secondaryMaxStr);
        if (isNaN(sMin) || isNaN(sMax)) {
          setError("Secondary axis limits must be valid numbers");
          return;
        }
        if (sMin >= sMax) {
          setError("Secondary Axis Minimum must be strictly less than Maximum");
          return;
        }
        onApplySecondaryLimits({ min: sMin, max: sMax });
      }
    }

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl p-4 flex flex-col gap-3.5"
        onClick={(e) => e.stopPropagation()}
        data-testid="axis-limits-dialog"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm">Y-Axis Limits</span>
            <span className="text-[10px] text-[var(--text-muted)] truncate max-w-[150px]">
              {plotTitle}
            </span>
          </div>
          <button
            onClick={onClose}
            className="w-6 h-6 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors text-sm"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleApply} className="flex flex-col gap-3">
          {/* Scale Mode */}
          <div>
            <label className="text-[10px] text-[var(--text-muted)] block mb-1">Scale Type</label>
            <div className="flex rounded bg-[var(--bg-inset)] p-0.5 border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => onToggleScaleMode("linear")}
                className={`flex-1 py-1 rounded text-xs font-medium transition-colors ${
                  scaleMode === "linear"
                    ? "bg-[var(--accent-muted)] text-[var(--accent-primary)] font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Linear
              </button>
              <button
                type="button"
                onClick={() => onToggleScaleMode("log")}
                className={`flex-1 py-1 rounded text-xs font-medium transition-colors ${
                  scaleMode === "log"
                    ? "bg-purple-500/20 text-purple-400 font-semibold"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Logarithmic
              </button>
            </div>
          </div>

          {/* Primary Axis Limits */}
          <div className="flex flex-col gap-2 p-2.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-inset)]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                Left Y-Axis ({primaryUnit || "Values"})
              </span>
              <label className="flex items-center gap-1.5 cursor-pointer text-[10px] text-[var(--text-muted)]">
                <input
                  type="checkbox"
                  checked={primaryAuto}
                  onChange={(e) => {
                    setPrimaryAuto(e.target.checked);
                    if (e.target.checked) {
                      setPrimaryMinStr(autoPrimaryLimits.min.toFixed(3));
                      setPrimaryMaxStr(autoPrimaryLimits.max.toFixed(3));
                    }
                  }}
                  className="w-3.5 h-3.5 rounded border-[var(--border-subtle)] text-[var(--accent-primary)] focus:ring-0"
                />
                Auto-fit
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-[var(--text-muted)] block mb-0.5">Min</label>
                <input
                  type="text"
                  disabled={primaryAuto}
                  value={primaryMinStr}
                  onChange={(e) => {
                    setPrimaryMinStr(e.target.value);
                    setError(null);
                  }}
                  className="w-full h-7 px-2 text-xs rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none font-mono disabled:opacity-50"
                />
              </div>
              <div>
                <label className="text-[10px] text-[var(--text-muted)] block mb-0.5">Max</label>
                <input
                  type="text"
                  disabled={primaryAuto}
                  value={primaryMaxStr}
                  onChange={(e) => {
                    setPrimaryMaxStr(e.target.value);
                    setError(null);
                  }}
                  className="w-full h-7 px-2 text-xs rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none font-mono disabled:opacity-50"
                />
              </div>
            </div>
          </div>

          {/* Secondary Axis Limits (if present) */}
          {hasSecondaryAxis && (
            <div className="flex flex-col gap-2 p-2.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-inset)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-primary)]">
                  Right Y-Axis ({secondaryUnit})
                </span>
                <label className="flex items-center gap-1.5 cursor-pointer text-[10px] text-[var(--text-muted)]">
                  <input
                    type="checkbox"
                    checked={secondaryAuto}
                    onChange={(e) => {
                      setSecondaryAuto(e.target.checked);
                      if (e.target.checked) {
                        setSecondaryMinStr(autoSecondaryLimits.min.toFixed(3));
                        setSecondaryMaxStr(autoSecondaryLimits.max.toFixed(3));
                      }
                    }}
                    className="w-3.5 h-3.5 rounded border-[var(--border-subtle)] text-[var(--accent-primary)] focus:ring-0"
                  />
                  Auto-fit
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-[var(--text-muted)] block mb-0.5">Min</label>
                  <input
                    type="text"
                    disabled={secondaryAuto}
                    value={secondaryMinStr}
                    onChange={(e) => {
                      setSecondaryMinStr(e.target.value);
                      setError(null);
                    }}
                    className="w-full h-7 px-2 text-xs rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none font-mono disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--text-muted)] block mb-0.5">Max</label>
                  <input
                    type="text"
                    disabled={secondaryAuto}
                    value={secondaryMaxStr}
                    onChange={(e) => {
                      setSecondaryMaxStr(e.target.value);
                      setError(null);
                    }}
                    className="w-full h-7 px-2 text-xs rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none font-mono disabled:opacity-50"
                  />
                </div>
              </div>
            </div>
          )}

          {error && <span className="text-xs text-red-400 font-medium">{error}</span>}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1 rounded text-xs font-medium bg-[var(--accent-primary)] text-black font-semibold hover:opacity-90 transition-opacity"
            >
              Apply Limits
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
