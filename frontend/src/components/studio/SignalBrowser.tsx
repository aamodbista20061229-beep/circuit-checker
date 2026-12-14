import React, { useMemo, useState } from "react";
import type { SignalDefinition } from "../../utils/waveformSignalEngine";
import { MathFormattedSignal, MathFormattedUnit } from "../../utils/mathTypography";

export interface SignalBrowserProps {
  signals: SignalDefinition[];
  activeSignalIdsByPlot: Record<string, string[]>;
  activePlotId: string;
  plots?: { id: string; title: string }[];
  onSelectPlot?: (plotId: string) => void;
  onToggleSignalInPlot: (plotId: string, signalId: string) => void;
  className?: string;
}

export const SignalBrowser: React.FC<SignalBrowserProps> = ({
  signals,
  activeSignalIdsByPlot,
  activePlotId,
  plots,
  onSelectPlot,
  onToggleSignalInPlot,
  className = "",
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [isAdvancedExpanded, setIsAdvancedExpanded] = useState<boolean>(false);

  const categories = ["All", "Voltage", "Current", "Derivatives", "Power & Energy", "System"];

  // Helper to distinguish Common vs Advanced signals:
  // Common signals:
  // - Voltage: node & component voltage (kind === "voltage")
  // - Current: branch & component current (kind === "current")
  // - Power: instantaneous & total power (kind === "power_instantaneous" || kind === "total_power")
  // Advanced signals:
  // - Derivatives (voltage_deriv1, voltage_deriv2, current_deriv1, current_deriv2)
  // - Energy (energy_stored, energy_transferred, total_energy)
  // - Any other specialized measurements
  const isCommonSignal = (sig: SignalDefinition) => {
    return (
      sig.kind === "voltage" ||
      sig.kind === "current" ||
      sig.kind === "power_instantaneous" ||
      sig.kind === "total_power"
    );
  };

  const { commonSignals, advancedSignals } = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    const matchesFilter = (sig: SignalDefinition) => {
      const matchesCategory =
        selectedCategory === "All" || sig.category === selectedCategory;
      const matchesSearch =
        q === "" ||
        sig.label.toLowerCase().includes(q) ||
        sig.sourceName.toLowerCase().includes(q) ||
        sig.unit.toLowerCase().includes(q) ||
        sig.kind.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    };

    const common: SignalDefinition[] = [];
    const advanced: SignalDefinition[] = [];

    for (const sig of signals) {
      if (matchesFilter(sig)) {
        if (isCommonSignal(sig)) {
          common.push(sig);
        } else {
          advanced.push(sig);
        }
      }
    }

    return { commonSignals: common, advancedSignals: advanced };
  }, [signals, selectedCategory, searchQuery]);

  const activeSignalsInCurrentPlot = useMemo(() => {
    return new Set(activeSignalIdsByPlot[activePlotId] ?? []);
  }, [activeSignalIdsByPlot, activePlotId]);

  // Track how many advanced signals are currently active in this plot
  const activeAdvancedCount = useMemo(() => {
    const activeIds = activeSignalIdsByPlot[activePlotId] ?? [];
    let count = 0;
    for (const s of signals) {
      if (!isCommonSignal(s) && activeIds.includes(s.id)) count++;
    }
    return count;
  }, [signals, activeSignalIdsByPlot, activePlotId]);

  // Track distinct physical units already in the active plot (max 2: primary left, secondary right)
  const activePlotUnits = useMemo(() => {
    const ids = activeSignalIdsByPlot[activePlotId] ?? [];
    const signalMap = new Map(signals.map((s) => [s.id, s]));
    const units = new Set<string>();
    for (const id of ids) {
      const s = signalMap.get(id);
      if (s) units.add(s.unit);
    }
    return units;
  }, [signals, activeSignalIdsByPlot, activePlotId]);

  // Auto-expand advanced section if user is actively searching or specifically filtered to Derivatives / System
  const shouldExpandAdvanced =
    isAdvancedExpanded ||
    searchQuery.trim().length > 0 ||
    selectedCategory === "Derivatives" ||
    selectedCategory === "System";

  const renderSignalItem = (sig: SignalDefinition) => {
    const isChecked = activeSignalsInCurrentPlot.has(sig.id);
    const isIncompatibleWithActivePlot =
      !isChecked &&
      !activePlotUnits.has(sig.unit) &&
      activePlotUnits.size >= 2;

    // Find all plots containing this signal
    const containingPlotIds = Object.entries(activeSignalIdsByPlot)
      .filter(([_, ids]) => ids.includes(sig.id))
      .map(([plotId]) => plotId);

    return (
      <label
        key={sig.id}
        data-testid={`signal-item-${sig.id}`}
        className={`flex items-center justify-between gap-2 px-2 py-1.5 text-[11px] rounded cursor-pointer transition-colors ${
          isChecked
            ? "bg-[var(--accent-muted)]/30 text-[var(--text-primary)]"
            : isIncompatibleWithActivePlot
            ? "hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] opacity-80"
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
              {containingPlotIds.length > 0 && (
                <>
                  <span>•</span>
                  <span className="text-[var(--accent-primary)] font-semibold">
                    {containingPlotIds.join(", ").toUpperCase()}
                  </span>
                </>
              )}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isIncompatibleWithActivePlot && (
            <span
              title="Active plot already contains 2 independent physical units. Assign to another plot or add a new plot to prevent dimensional distortion."
              className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-400 font-mono text-[8.5px] border border-amber-500/30"
            >
              3rd Unit
            </span>
          )}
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
  };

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
        {commonSignals.length === 0 && advancedSignals.length === 0 ? (
          <div className="p-4 text-center text-[11px] text-[var(--text-muted)]">
            No matching signals found
          </div>
        ) : (
          <>
            {/* Common Signals Section (Visible by Default) */}
            {commonSignals.length > 0 && (
              <div className="mb-2">
                <div className="px-2 py-1 text-[10px] font-semibold text-[var(--text-muted)] tracking-wider uppercase flex items-center justify-between">
                  <span>Common Signals</span>
                  <span className="font-mono text-[9px] text-[var(--text-muted)]">
                    {commonSignals.length}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  {commonSignals.map((sig) => renderSignalItem(sig))}
                </div>
              </div>
            )}

            {/* Advanced Signals Section (Collapsed by Default) */}
            {advancedSignals.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setIsAdvancedExpanded((prev) => !prev)}
                  className="w-full flex items-center justify-between px-2 py-1.5 text-[10.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] rounded transition-colors"
                  data-testid="toggle-advanced-signals"
                >
                  <span className="flex items-center gap-1.5">
                    <span className="text-[10px]">{shouldExpandAdvanced ? "▼" : "▶"}</span>
                    <span>Advanced Signals</span>
                    <span className="text-[9.5px] font-normal text-[var(--text-muted)]">
                      (Derivatives, Energy)
                    </span>
                  </span>
                  <div className="flex items-center gap-1">
                    {activeAdvancedCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-[var(--accent-primary)]/20 text-[var(--accent-primary)] font-mono text-[8.5px]">
                        {activeAdvancedCount} on
                      </span>
                    )}
                    <span className="text-[9px] font-mono text-[var(--text-muted)]">
                      {advancedSignals.length}
                    </span>
                  </div>
                </button>

                {shouldExpandAdvanced && (
                  <div className="flex flex-col gap-0.5 mt-1 pl-1" data-testid="advanced-signals-list">
                    {advancedSignals.map((sig) => renderSignalItem(sig))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Target Subplot Selector */}
      <div className="p-2 border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] flex items-center justify-between text-[10.5px]">
        <span className="text-[var(--text-muted)]">Target Plot:</span>
        {plots && plots.length > 0 && onSelectPlot ? (
          <select
            value={activePlotId}
            onChange={(e) => onSelectPlot(e.target.value)}
            className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px] text-[var(--accent-primary)] focus:outline-none focus:border-[var(--accent-primary)] cursor-pointer"
            aria-label="Select Target Subplot"
          >
            {plots.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        ) : (
          <span className="font-mono text-[var(--accent-primary)] font-semibold">
            {activePlotId.toUpperCase()}
          </span>
        )}
      </div>
    </div>
  );
};
