import React, { useEffect, useRef, useState } from "react";
import { ComponentCatalogItem, ComponentParameters } from "../../types/workspace";
import { SchematicSymbol } from "../symbols/SchematicSymbols";
import { Tooltip } from "../ui/Tooltip";
import { MathFormattedText } from "../../utils/mathTypography";

interface ComponentPropertiesPanelProps {
  component: ComponentCatalogItem;
  currentParams?: ComponentParameters;
  onUpdateParams: (params: ComponentParameters) => void;
  onClose: () => void;
}

export const ComponentPropertiesPanel: React.FC<ComponentPropertiesPanelProps> = ({
  component,
  currentParams,
  onUpdateParams,
  onClose,
}) => {
  const initialParams = currentParams || component.defaultParams || {
    value: 1,
    unit: component.unit,
  };

  const [valueInput, setValueInput] = useState<string>(String(initialParams.value));
  const [unit, setUnit] = useState<string>(initialParams.unit);
  const [secondaryValueInput, setSecondaryValueInput] = useState<string>(
    initialParams.secondaryValue !== undefined ? String(initialParams.secondaryValue) : "1000"
  );
  const [secondaryUnit, setSecondaryUnit] = useState<string>(
    initialParams.secondaryUnit || "Hz"
  );
  const [phaseInput, setPhaseInput] = useState<string>(
    initialParams.phase !== undefined ? String(initialParams.phase) : "0"
  );
  const [events, setEvents] = useState<Array<{ time_s: number; target_state: "open" | "closed" }>>(
    initialParams.switchEvents || []
  );
  const [newEventTime, setNewEventTime] = useState<string>("0.001");
  const [newEventTarget, setNewEventTarget] = useState<"open" | "closed">("closed");
  const [validationError, setValidationError] = useState<string | null>(null);

  // Section collapse states
  const [identityOpen, setIdentityOpen] = useState(true);
  const [electricalOpen, setElectricalOpen] = useState(true);
  const [initialConditionsOpen, setInitialConditionsOpen] = useState(true);
  const [eventsOpen, setEventsOpen] = useState(true);

  const panelRef = useRef<HTMLDivElement>(null);

  // Sync local state when active component or stored params change
  useEffect(() => {
    const p = currentParams || component.defaultParams || { value: 1, unit: component.unit };
    setValueInput(String(p.value));
    setUnit(p.unit);
    if (p.secondaryValue !== undefined) setSecondaryValueInput(String(p.secondaryValue));
    if (p.secondaryUnit) setSecondaryUnit(p.secondaryUnit);
    if (p.phase !== undefined) setPhaseInput(String(p.phase));
    if (p.switchEvents) setEvents(p.switchEvents);
    setValidationError(null);
  }, [component, currentParams]);

  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape") return;

    const target = e.target as HTMLElement | null;
    const isInput = target?.tagName === "INPUT" || target?.tagName === "SELECT";

    if (isInput) {
      e.preventDefault();
      e.stopPropagation();
      target?.blur();
      panelRef.current?.focus();
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    onClose();
  };

  const unitOptions: Record<string, string[]> = {
    RESISTOR: ["Ω", "kΩ", "MΩ"],
    INDUCTOR: ["µH", "mH", "H"],
    CAPACITOR: ["pF", "nF", "µF", "mF", "F"],
    DC_VOLTAGE_SOURCE: ["mV", "V", "kV"],
    AC_VOLTAGE_SOURCE: ["mV", "V", "kV"],
    DC_CURRENT_SOURCE: ["µA", "mA", "A"],
    AC_CURRENT_SOURCE: ["µA", "mA", "A"],
    GROUND: ["V"],
  };

  const presets: Record<string, { label: string; value: number; unit: string }[]> = {
    RESISTOR: [
      { label: "100 Ω", value: 100, unit: "Ω" },
      { label: "1 kΩ", value: 1, unit: "kΩ" },
      { label: "4.7 kΩ", value: 4.7, unit: "kΩ" },
      { label: "10 kΩ", value: 10, unit: "kΩ" },
      { label: "100 kΩ", value: 100, unit: "kΩ" },
    ],
    INDUCTOR: [
      { label: "100 µH", value: 100, unit: "µH" },
      { label: "1 mH", value: 1, unit: "mH" },
      { label: "10 mH", value: 10, unit: "mH" },
      { label: "100 mH", value: 100, unit: "mH" },
    ],
    CAPACITOR: [
      { label: "100 pF", value: 100, unit: "pF" },
      { label: "10 nF", value: 10, unit: "nF" },
      { label: "1 µF", value: 1, unit: "µF" },
      { label: "10 µF", value: 10, unit: "µF" },
      { label: "100 µF", value: 100, unit: "µF" },
    ],
    DC_VOLTAGE_SOURCE: [
      { label: "3.3 V", value: 3.3, unit: "V" },
      { label: "5 V", value: 5, unit: "V" },
      { label: "10 V", value: 10, unit: "V" },
      { label: "12 V", value: 12, unit: "V" },
      { label: "24 V", value: 24, unit: "V" },
    ],
    DC_CURRENT_SOURCE: [
      { label: "1 mA", value: 1, unit: "mA" },
      { label: "10 mA", value: 10, unit: "mA" },
      { label: "100 mA", value: 100, unit: "mA" },
      { label: "1 A", value: 1, unit: "A" },
    ],
  };

  const isAC =
    component.type === "AC_VOLTAGE_SOURCE" || component.type === "AC_CURRENT_SOURCE";
  const isGround = component.type === "GROUND";
  const isSwitch = component.type === "SWITCH";

  const primaryLabel = component.type.includes("VOLTAGE")
    ? "Amplitude"
    : component.type.includes("CURRENT")
    ? "Amplitude"
    : component.type === "RESISTOR"
    ? "Resistance"
    : component.type === "INDUCTOR"
    ? "Inductance"
    : "Capacitance";

  const handleApply = (
    newValStr = valueInput,
    newUnit = unit,
    newSecStr = secondaryValueInput,
    newPhaseStr = phaseInput
  ) => {
    const num = parseFloat(newValStr);
    if (isNaN(num)) {
      setValidationError("Enter a valid numeric value.");
      return;
    }

    if (["RESISTOR", "INDUCTOR", "CAPACITOR"].includes(component.type) && num <= 0) {
      setValidationError("Passive component values must be strictly positive (> 0).");
      return;
    }

    let secNum: number | undefined = undefined;
    if (isAC) {
      secNum = parseFloat(newSecStr);
      if (isNaN(secNum) || secNum <= 0) {
        setValidationError("Frequency must be a positive number (> 0 Hz).");
        return;
      }
    }

    let phaseNum: number | undefined = undefined;
    if (isAC) {
      phaseNum = parseFloat(newPhaseStr);
      if (isNaN(phaseNum)) {
        setValidationError("Phase must be a valid angle in degrees.");
        return;
      }
    }

    setValidationError(null);
    onUpdateParams({
      value: num,
      unit: newUnit,
      secondaryValue: secNum,
      secondaryUnit: secNum !== undefined ? secondaryUnit : undefined,
      phase: phaseNum,
      switchEvents: isSwitch ? events : undefined,
    });
  };

  const handleUpdateEvents = (nextEvents: Array<{ time_s: number; target_state: "open" | "closed" }>) => {
    const sorted = [...nextEvents].sort((a, b) => a.time_s - b.time_s);
    setEvents(sorted);
    onUpdateParams({
      value: parseFloat(valueInput) || 0,
      unit,
      switchEvents: sorted,
    });
  };

  const displayPreview = () => {
    const num = parseFloat(valueInput);
    if (isNaN(num)) return "—";
    if (isGround) return "0 V (GND)";
    if (isAC) {
      const ph = parseFloat(phaseInput) || 0;
      const freq = parseFloat(secondaryValueInput) || 1000;
      return `${num} ${unit} ∠ ${ph}° @ ${freq} ${secondaryUnit}`;
    }
    return `${num} ${unit}`;
  };

  const currentNumericVal = parseFloat(valueInput);

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      role="region"
      aria-label="Component Properties"
      onKeyDown={handlePanelKeyDown}
      className="
        w-full h-full flex flex-col select-none overflow-y-auto outline-none
        max-w-[calc(100% - 2rem)] max-h-[min(380px,calc(100% - 2rem))]
      "
      style={{
        backgroundColor: "var(--bg-surface)",
        color: "var(--text-primary)",
      }}
    >
      {/* Figma-style Header: 36px height, compact, clean typography */}
      <div
        className="h-9 px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-5 h-5 flex items-center justify-center shrink-0 text-[var(--accent-primary)]"
            title={component.name}
          >
            <SchematicSymbol type={component.type} className="w-5 h-4" />
          </div>
          <span className="text-[11px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
            {component.name}
          </span>
          <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[var(--text-muted)] shrink-0">
            <MathFormattedText text={component.prefix} />
          </span>
        </div>

        <Tooltip content="Close Properties" shortcut="Esc" position="left">
          <button
            type="button"
            onClick={onClose}
            className="w-5 h-5 flex items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
            aria-label="Close Properties"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </Tooltip>
      </div>

      {/* Validation Banner if error */}
      {validationError && (
        <div
          role="alert"
          className="px-3 py-1.5 text-[11px] border-b flex items-center gap-1.5 bg-red-500/10 border-red-500/30 text-red-400 shrink-0"
        >
          <svg className="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span className="truncate">{validationError}</span>
        </div>
      )}

      {/* Inspector Body: MATLAB Engineering Parameter Table Layout */}
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] text-[11px]">

        {/* 1. Identity Section */}
        <div>
          <button
            type="button"
            onClick={() => setIdentityOpen(!identityOpen)}
            className="w-full h-7 px-3 flex items-center justify-between text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] transition-colors"
          >
            <span>Identity</span>
            <svg
              className={`w-3 h-3 text-[var(--text-muted)] transition-transform duration-150 ${identityOpen ? "rotate-90" : ""}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
          {identityOpen && (
            <div className="px-3 pb-2 pt-0.5">
              <table className="w-full border-collapse text-[11px]">
                <tbody>
                  <tr className="border-b border-[var(--border-subtle)]/40 h-6">
                    <td className="text-[var(--text-muted)] w-28 py-0.5">Reference</td>
                    <td className="font-mono font-medium text-[var(--text-primary)] text-right py-0.5">
                      {component.prefix}1
                    </td>
                  </tr>
                  <tr className="border-b border-[var(--border-subtle)]/40 h-6">
                    <td className="text-[var(--text-muted)] py-0.5">Class</td>
                    <td className="text-[var(--text-primary)] text-right py-0.5 truncate">{component.category}</td>
                  </tr>
                  <tr className="h-6">
                    <td className="text-[var(--text-muted)] py-0.5">Terminals</td>
                    <td className="font-mono text-[var(--text-secondary)] text-right py-0.5">
                      {component.terminalCount}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 2. Electrical Parameters Section */}
        <div>
          <button
            type="button"
            onClick={() => setElectricalOpen(!electricalOpen)}
            className="w-full h-7 px-3 flex items-center justify-between text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] transition-colors"
          >
            <span>Electrical Parameters</span>
            <svg
              className={`w-3 h-3 text-[var(--text-muted)] transition-transform duration-150 ${electricalOpen ? "rotate-90" : ""}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
          {electricalOpen && (
            <div className="px-3 pb-2.5 pt-0.5 space-y-2">
              {isGround ? (
                <table className="w-full border-collapse text-[11px]">
                  <tbody>
                    <tr className="h-6">
                      <td className="text-[var(--text-muted)] w-28 py-0.5">Potential</td>
                      <td className="font-mono font-semibold text-emerald-400 text-right py-0.5">0.000 V</td>
                    </tr>
                    <tr className="h-6">
                      <td className="text-[var(--text-muted)] py-0.5">Datum</td>
                      <td className="font-mono text-[var(--text-secondary)] text-right py-0.5">Node 0</td>
                    </tr>
                  </tbody>
                </table>
              ) : isSwitch ? (
                <table className="w-full border-collapse text-[11px]">
                  <tbody>
                    <tr className="h-7 border-b border-[var(--border-subtle)]/40">
                      <td className="text-[var(--text-muted)] w-24 py-1">Initial State</td>
                      <td className="py-1 text-right">
                        <div className="inline-flex rounded border border-[var(--border-subtle)] p-0.5 bg-[var(--bg-inset)]">
                          <button
                            type="button"
                            data-testid="switch-open-btn"
                            onClick={() => {
                              setValueInput("0");
                              onUpdateParams({
                                value: 0,
                                unit: "",
                                switchEvents: events,
                              });
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors ${
                              parseFloat(valueInput) <= 0.5
                                ? "bg-[var(--accent-primary)] text-white"
                                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            data-testid="switch-closed-btn"
                            onClick={() => {
                              setValueInput("1");
                              onUpdateParams({
                                value: 1,
                                unit: "",
                                switchEvents: events,
                              });
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors ${
                              parseFloat(valueInput) > 0.5
                                ? "bg-[var(--accent-primary)] text-white"
                                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            Closed
                          </button>
                        </div>
                      </td>
                    </tr>
                    <tr className="h-6">
                      <td className="text-[var(--text-muted)] py-0.5">On Resistance</td>
                      <td className="font-mono text-[var(--text-secondary)] text-right py-0.5">1.00 mΩ</td>
                    </tr>
                    <tr className="h-6">
                      <td className="text-[var(--text-muted)] py-0.5">Off Resistance</td>
                      <td className="font-mono text-[var(--text-secondary)] text-right py-0.5">100 MΩ</td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <div className="space-y-2">
                  {/* Parameter Entry Row */}
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="cb-prop-primary-val"
                      className="text-[var(--text-secondary)] text-[11px] truncate shrink-0 w-24"
                    >
                      {primaryLabel}
                    </label>
                    <div
                      className="flex items-stretch flex-1 min-w-0 rounded border bg-[var(--bg-inset)] focus-within:border-[var(--accent-primary)] focus-within:ring-1 focus-within:ring-[var(--accent-primary)] transition-all"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <input
                        id="cb-prop-primary-val"
                        type="number"
                        step="any"
                        value={valueInput}
                        onChange={(e) => {
                          setValueInput(e.target.value);
                          handleApply(e.target.value, unit, secondaryValueInput, phaseInput);
                        }}
                        className="cb-no-spinner w-full px-2 py-1 bg-transparent text-[11px] font-mono outline-none text-right"
                        style={{ color: "var(--text-primary)" }}
                      />
                      <select
                        aria-label="Unit"
                        value={unit}
                        onChange={(e) => {
                          setUnit(e.target.value);
                          handleApply(valueInput, e.target.value, secondaryValueInput, phaseInput);
                        }}
                        className="appearance-none bg-transparent pl-1.5 pr-2 py-1 text-[11px] font-mono text-[var(--text-secondary)] outline-none border-l border-[var(--border-subtle)] cursor-pointer"
                      >
                        {(unitOptions[component.type] || [component.unit]).map((u) => (
                          <option
                            key={u}
                            value={u}
                            style={{
                              backgroundColor: "var(--bg-surface)",
                              color: "var(--text-primary)",
                            }}
                          >
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* AC Frequency & Phase */}
                  {isAC && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="cb-prop-freq"
                          className="text-[var(--text-secondary)] text-[11px] truncate shrink-0 w-24"
                        >
                          Frequency ({secondaryUnit})
                        </label>
                        <div
                          className="flex items-stretch flex-1 min-w-0 rounded border bg-[var(--bg-inset)] focus-within:border-[var(--accent-primary)] focus-within:ring-1 focus-within:ring-[var(--accent-primary)] transition-all"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          <input
                            id="cb-prop-freq"
                            type="number"
                            step="any"
                            value={secondaryValueInput}
                            onChange={(e) => {
                              setSecondaryValueInput(e.target.value);
                              handleApply(valueInput, unit, e.target.value, phaseInput);
                            }}
                            className="cb-no-spinner w-full px-2 py-1 bg-transparent text-[11px] font-mono outline-none text-right"
                            style={{ color: "var(--text-primary)" }}
                          />
                          <span className="flex items-center px-2 py-1 text-[10px] font-mono text-[var(--text-muted)] border-l border-[var(--border-subtle)] select-none">
                            {secondaryUnit}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="cb-prop-phase"
                          className="text-[var(--text-secondary)] text-[11px] truncate shrink-0 w-24"
                        >
                          Phase (deg)
                        </label>
                        <div
                          className="flex items-stretch flex-1 min-w-0 rounded border bg-[var(--bg-inset)] focus-within:border-[var(--accent-primary)] focus-within:ring-1 focus-within:ring-[var(--accent-primary)] transition-all"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          <input
                            id="cb-prop-phase"
                            type="number"
                            step="any"
                            value={phaseInput}
                            onChange={(e) => {
                              setPhaseInput(e.target.value);
                              handleApply(valueInput, unit, secondaryValueInput, e.target.value);
                            }}
                            className="cb-no-spinner w-full px-2 py-1 bg-transparent text-[11px] font-mono outline-none text-right"
                            style={{ color: "var(--text-primary)" }}
                          />
                          <span className="flex items-center px-2 py-1 text-[10px] font-mono text-[var(--text-muted)] border-l border-[var(--border-subtle)] select-none">
                            °
                          </span>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Standard Value Quick Presets: Compact chips */}
                  {presets[component.type] && (
                    <div className="pt-1">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-medium text-[var(--text-muted)]">Standard Values</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {presets[component.type].map((p) => {
                          const isActive =
                            !isNaN(currentNumericVal) &&
                            currentNumericVal === p.value &&
                            unit === p.unit;
                          return (
                            <button
                              key={p.label}
                              type="button"
                              onClick={() => {
                                setValueInput(String(p.value));
                                setUnit(p.unit);
                                handleApply(String(p.value), p.unit, secondaryValueInput, phaseInput);
                              }}
                              aria-pressed={isActive}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                                isActive
                                  ? "bg-[var(--accent-muted)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold"
                                  : "bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                              }`}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 3. Initial Conditions / State (For R/L/C/Sources) */}
        {!isSwitch && !isGround && (
          <div>
            <button
              type="button"
              onClick={() => setInitialConditionsOpen(!initialConditionsOpen)}
              className="w-full h-7 px-3 flex items-center justify-between text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] transition-colors"
            >
              <span>Initial Conditions</span>
              <svg
                className={`w-3 h-3 text-[var(--text-muted)] transition-transform duration-150 ${initialConditionsOpen ? "rotate-90" : ""}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
            {initialConditionsOpen && (
              <div className="px-3 pb-2 pt-0.5">
                <table className="w-full border-collapse text-[11px]">
                  <tbody>
                    <tr className="border-b border-[var(--border-subtle)]/40 h-6">
                      <td className="text-[var(--text-muted)] w-28 py-0.5">
                        {component.type === "CAPACITOR"
                          ? "Initial Voltage V(0)"
                          : component.type === "INDUCTOR"
                          ? "Initial Current I(0)"
                          : "Operating State"}
                      </td>
                      <td className="font-mono text-[var(--text-secondary)] text-right py-0.5">
                        {component.type === "CAPACITOR"
                          ? "0.000 V"
                          : component.type === "INDUCTOR"
                          ? "0.000 A"
                          : "Linear Passive"}
                      </td>
                    </tr>
                    <tr className="h-6">
                      <td className="text-[var(--text-muted)] py-0.5">Tolerance</td>
                      <td className="font-mono text-[var(--text-secondary)] text-right py-0.5">
                        {component.type === "RESISTOR" ? "±5 % (Standard)" : "±10 %"}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 4. Switching Transitions Section (Switches only) */}
        {isSwitch && (
          <div>
            <button
              type="button"
              onClick={() => setEventsOpen(!eventsOpen)}
              className="w-full h-7 px-3 flex items-center justify-between text-[10px] uppercase font-semibold tracking-wider text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] transition-colors"
            >
              <span>Switching Events</span>
              <span className="font-mono text-[10px] text-[var(--text-muted)] lowercase">
                {events.length} event{events.length === 1 ? "" : "s"}
              </span>
            </button>
            {eventsOpen && (
              <div className="px-3 pb-2.5 pt-0.5 space-y-2">
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {events.length === 0 ? (
                    <div className="py-2 text-[10.5px] text-[var(--text-muted)] text-center font-mono">
                      No transitions scheduled
                    </div>
                  ) : (
                    events.map((ev, idx) => (
                      <div
                        key={idx}
                        className="px-2 py-1 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] flex items-center justify-between text-[11px] font-mono"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-[var(--accent-primary)] font-semibold">t = {ev.time_s}s</span>
                          <span className="text-[var(--text-muted)]">→</span>
                          <span
                            className={`px-1 py-0.1 rounded text-[10px] uppercase font-bold ${
                              ev.target_state === "closed"
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-amber-500/15 text-amber-400"
                            }`}
                          >
                            {ev.target_state}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove event at ${ev.time_s}s`}
                          onClick={() => {
                            const next = events.filter((_, i) => i !== idx);
                            handleUpdateEvents(next);
                          }}
                          className="text-[var(--text-muted)] hover:text-red-400 px-1 text-xs"
                        >
                          ✕
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Add Event Row */}
                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    type="number"
                    step="any"
                    min="0.000001"
                    value={newEventTime}
                    placeholder="Time (s)"
                    onChange={(e) => setNewEventTime(e.target.value)}
                    className="w-20 px-1.5 py-1 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[11px] font-mono text-right"
                  />
                  <select
                    value={newEventTarget}
                    onChange={(e) => setNewEventTarget(e.target.value as "open" | "closed")}
                    className="px-1.5 py-1 rounded bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[11px] font-medium"
                  >
                    <option value="closed">Closed</option>
                    <option value="open">Open</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const t = parseFloat(newEventTime);
                      if (isNaN(t) || t <= 0) {
                        setValidationError("Event time must be strictly positive (> 0 s).");
                        return;
                      }
                      if (events.some((e) => Math.abs(e.time_s - t) < 1e-12)) {
                        setValidationError(`An event at time ${t}s already exists.`);
                        return;
                      }
                      setValidationError(null);
                      handleUpdateEvents([...events, { time_s: t, target_state: newEventTarget }]);
                    }}
                    className="flex-1 py-1 px-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] text-[11px] font-medium text-center transition-colors"
                  >
                    + Add
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. Active Specification Summary Readout */}
        <div className="px-3 py-2 bg-[var(--bg-inset)]/40 flex items-center justify-between text-[11px]">
          <span className="text-[10px] uppercase font-semibold text-[var(--text-muted)]">Active Spec</span>
          <span className="font-mono font-medium text-[var(--accent-primary)] truncate">
            {displayPreview()}
          </span>
        </div>
      </div>
    </div>
  );
};