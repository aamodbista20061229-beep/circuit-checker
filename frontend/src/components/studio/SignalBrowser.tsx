import React, { useMemo, useState } from "react";
import type { SignalDefinition } from "../../utils/waveformSignalEngine";
import { MathFormattedSignal, MathFormattedUnit } from "../../utils/mathTypography";

export interface SignalBrowserProps {
  signals: SignalDefinition[];
  activeSignalIdsByPlot: Record<string, string[]>;
  activePlotId: string;
  onToggleSignalInPlot: (plotId: string, signalId: string) => void;
  className?: string;
}

export const SignalBrowser: React.FC<SignalBrowserProps> = ({
  signals,
  activeSignalIdsByPlot,
  activePlotId,
  onToggleSignalInPlot,
  className = "",
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");

  const categories = ["All", "Voltage", "Current", "Derivatives", "Power & Energy", "System"];

  const filteredSignals = useMemo(() => {
    return signals.filter((sig) => {
      const matchesCategory =
        selectedCategory === "All" || sig.category === selectedCategory;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        q === "" ||
        sig.label.toLowerCase().includes(q) ||
        sig.sourceName.toLowerCase().includes(q) ||
        sig.unit.toLowerCase().includes(q) ||
        sig.kind.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [signals, selectedCategory, searchQuery]);

  const activeSignalsInCurrentPlot = useMemo(() => {
    return new Set(activeSignalIdsByPlot[activePlotId] ?? []);
  }, [activeSignalIdsByPlot, activePlotId]);

  return (
    <div
      className={`flex flex-col h-full border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] select-none ${className}`}
      data-testid="signal-browser"
    >
      {/* Search Header */}
      <div className="p-2 border-b border-[var(--border-subtle)] flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider uppercase text-[var(--text-muted)]">
          <span>Signal Explorer</span>
          <span className="text-[10px] font-mono text-[var(--accent-primary)]">
            {signals.length} Signals
          </span>
        </div>
        <div className="relative">
          <input
            type="text"
            placeholder="Search signals, components, units..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-6 px-2 text-[11px] rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] focus:border-[var(--accent-primary)] focus:outline-none text-[var(--text-primary)] placeholder-[var(--text-muted)]"
            data-testid="signal-search-input"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              ✕
            </button>
          )}
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium whitespace-nowrap transition-colors ${
                selectedCategory === cat
                  ? "bg-[var(--accent-primary)] text-black font-semibold"
                  : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Signal List */}
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]/40 p-1">
        {filteredSignals.length === 0 ? (
          <div className="p-4 text-center text-[11px] text-[var(--text-muted)]">
            No matching signals found
          </div>
        ) : (
          filteredSignals.map((sig) => {
            const isChecked = activeSignalsInCurrentPlot.has(sig.id);

            return (
              <label
                key={sig.id}
                data-testid={`signal-item-${sig.id}`}
                className={`flex items-center justify-between gap-2 px-2 py-1.5 text-[11px] rounded cursor-pointer transition-colors ${
                  isChecked
                    ? "bg-[var(--accent-muted)]/30 text-[var(--text-primary)]"
                    : "hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => onToggleSignalInPlot(activePlotId, sig.id)}
                    className="w-3.5 h-3.5 rounded border-[var(--border-subtle)] text-[var(--accent-primary)] focus:ring-0 cursor-pointer"
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="font-medium text-[11px] truncate flex items-center">
                      <MathFormattedSignal
                        label={sig.label}
                        sourceName={sig.sourceName}
                        kind={sig.kind}
                        symbol={sig.symbol}
                      />
                    </span>
                    <span className="text-[9.5px] font-mono text-[var(--text-muted)] flex items-center gap-1">
                      <span>{sig.sourceName}</span>
                      <span>•</span>
                      <span>{sig.category}</span>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <span className="px-1.5 py-0.5 rounded bg-[var(--bg-inset)] font-mono text-[9px] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                    <MathFormattedUnit unit={sig.unit} />
                  </span>
                  {sig.isDiscontinuous && (
                    <span
                      title="Discontinuous derivative across switching transition"
                      className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-400 font-mono text-[8.5px] border border-amber-500/30"
                    >
                      Disc
                    </span>
                  )}
                </div>
              </label>
            );
          })
        )}
      </div>

      {/* Target Subplot Indicator */}
      <div className="p-2 border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] flex items-center justify-between text-[10.5px]">
        <span className="text-[var(--text-muted)]">Target Plot:</span>
        <span className="font-mono text-[var(--accent-primary)] font-semibold">
          {activePlotId.toUpperCase()}
        </span>
      </div>
    </div>
  );
};
