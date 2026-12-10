import React, { useEffect, useRef, useState } from "react";
import { ComponentCatalogItem, ComponentParameters } from "../../types/workspace";
import { SchematicSymbol } from "../symbols/SchematicSymbols";
import { Tooltip } from "../ui/Tooltip";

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
  const [validationError, setValidationError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Sync local state when active component or stored params change
  useEffect(() => {
    const p = currentParams || component.defaultParams || { value: 1, unit: component.unit };
    setValueInput(String(p.value));
    setUnit(p.unit);
    if (p.secondaryValue !== undefined) setSecondaryValueInput(String(p.secondaryValue));
    if (p.secondaryUnit) setSecondaryUnit(p.secondaryUnit);
    if (p.phase !== undefined) setPhaseInput(String(p.phase));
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
    if (["AC_VOLTAGE_SOURCE", "AC_CURRENT_SOURCE"].includes(component.type)) {
      secNum = parseFloat(newSecStr);
      if (isNaN(secNum) || secNum <= 0) {
        setValidationError("Frequency must be a positive number (> 0 Hz).");
        return;
      }
    }

    let phaseNum: number | undefined = undefined;
    if (["AC_VOLTAGE_SOURCE", "AC_CURRENT_SOURCE"].includes(component.type)) {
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
    });
  };

  const isAC =
    component.type === "AC_VOLTAGE_SOURCE" || component.type === "AC_CURRENT_SOURCE";
  const isGround = component.type === "GROUND";

  const primaryLabel = component.type.includes("VOLTAGE")
    ? "Amplitude / Voltage"
    : component.type.includes("CURRENT")
    ? "Amplitude / Current"
    : component.type === "RESISTOR"
    ? "Resistance"
    : component.type === "INDUCTOR"
    ? "Inductance"
    : "Capacitance";

  const displayPreview = () => {
    const num = parseFloat(valueInput);
    if (isNaN(num)) return "—";
    if (isGround) return "0 V (Node 0)";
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
        absolute z-20 cb-panel select-none overflow-y-auto outline-none
        top-4 right-4 w-[276px] md:w-[300px]
        max-w-[calc(100% - 2rem)] max-h-[min(380px,calc(100% - 2rem))]
      "
    >
      {/* Panel Header */}
      <div
        className="px-3.5 py-3 flex items-center justify-between border-b gap-2"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-10 h-7 rounded-[var(--radius-control)] border flex items-center justify-center shrink-0"
            style={{
              backgroundColor: "var(--bg-inset)",
              borderColor: "var(--border-subtle)",
              color: "var(--accent-primary)",
            }}
          >
            <SchematicSymbol type={component.type} className="w-8 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="text-[12.5px] font-semibold truncate">{component.name}</h3>
              <span
                className="text-[10px] font-mono px-1 py-0.25 rounded border shrink-0 leading-none"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-secondary)",
                }}
              >
                {component.prefix}
              </span>
            </div>
            <p className="text-[10.5px] mt-0.5 truncate" style={{ color: "var(--text-muted)" }}>
              {component.category} · {component.terminalCount} Terminal
              {component.terminalCount > 1 ? "s" : ""}
            </p>
          </div>
        </div>

        <Tooltip content="Close Properties" shortcut="Esc" position="left">
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-[var(--radius-control)] cb-ghost-btn shrink-0"
            aria-label="Close Properties"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </Tooltip>
      </div>

      {/* Editable Properties Body */}
      <div className="p-3.5 space-y-3.5">
        {isGround ? (
          <div
            className="p-2.5 rounded-[var(--radius-card)] border text-xs"
            style={{
              backgroundColor: "var(--status-success-muted)",
              borderColor: "var(--status-success)",
            }}
          >
            <p className="font-semibold text-[11.5px]" style={{ color: "var(--status-success)" }}>
              Fixed 0 V Reference Datum
            </p>
            <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Defines global Node 0 (0 V) for Modified Nodal Analysis (MNA).
            </p>
          </div>
        ) : (
          <>
            {/* Compound Value + Unit Control */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="cb-prop-primary-val"
                  className="text-[11px] font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {primaryLabel}
                </label>
                <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
                  {component.prefix}
                </span>
              </div>

              <div
                className="flex items-stretch rounded-[var(--radius-control)] border overflow-hidden transition-colors hover:border-[var(--border-strong)] focus-within:border-[var(--accent-primary)] focus-within:ring-1 focus-within:ring-[var(--accent-primary)]"
                style={{
                  backgroundColor: "var(--bg-inset)",
                  borderColor: validationError ? "var(--status-danger)" : "var(--border-subtle)",
                }}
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
                  className="cb-no-spinner flex-1 min-w-0 px-2.5 py-1.5 bg-transparent text-[12px] font-mono outline-none"
                  style={{ color: "var(--text-primary)" }}
                />
                <div
                  className="w-px shrink-0"
                  style={{ backgroundColor: "var(--border-subtle)" }}
                />
                <div className="relative flex items-center shrink-0">
                  <select
                    aria-label="Unit"
                    value={unit}
                    onChange={(e) => {
                      setUnit(e.target.value);
                      handleApply(valueInput, e.target.value, secondaryValueInput, phaseInput);
                    }}
                    className="appearance-none pl-2.5 pr-6 py-1.5 text-[12px] font-mono font-medium outline-none border-0 cb-interactive-elevated text-[var(--text-primary)]"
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
                  <svg
                    className="w-3 h-3 absolute right-1.5 pointer-events-none"
                    style={{ color: "var(--text-muted)" }}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </div>
              </div>
            </div>

            {/* AC Frequency & Phase Inputs */}
            {isAC && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="cb-prop-freq"
                    className="block text-[10.5px] font-medium mb-1"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Frequency ({secondaryUnit})
                  </label>
                  <input
                    id="cb-prop-freq"
                    type="number"
                    step="any"
                    value={secondaryValueInput}
                    onChange={(e) => {
                      setSecondaryValueInput(e.target.value);
                      handleApply(valueInput, unit, e.target.value, phaseInput);
                    }}
                    className="cb-no-spinner w-full px-2.5 py-1.5 rounded-[var(--radius-control)] border text-[12px] font-mono outline-none hover:border-[var(--border-strong)] focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)]"
                    style={{
                      backgroundColor: "var(--bg-inset)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </div>
                <div>
                  <label
                    htmlFor="cb-prop-phase"
                    className="block text-[10.5px] font-medium mb-1"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Phase (deg °)
                  </label>
                  <input
                    id="cb-prop-phase"
                    type="number"
                    step="any"
                    value={phaseInput}
                    onChange={(e) => {
                      setPhaseInput(e.target.value);
                      handleApply(valueInput, unit, secondaryValueInput, e.target.value);
                    }}
                    className="cb-no-spinner w-full px-2.5 py-1.5 rounded-[var(--radius-control)] border text-[12px] font-mono outline-none hover:border-[var(--border-strong)] focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)]"
                    style={{
                      backgroundColor: "var(--bg-inset)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                    }}
                  />
                </div>
              </div>
            )}

            {/* Quick Value Presets */}
            {presets[component.type] && (
              <div>
                <span
                  className="block text-[10px] uppercase tracking-[0.06em] font-semibold mb-1.5"
                  style={{ color: "var(--text-muted)" }}
                >
                  Quick Presets
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {presets[component.type].map((p) => {
                    const isPresetActive =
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
                        aria-pressed={isPresetActive}
                        className={`px-2 py-1 rounded-[var(--radius-control)] text-[10.5px] font-mono border cb-focus-ring cursor-pointer ${
                          isPresetActive ? "font-semibold" : "cb-interactive-elevated"
                        }`}
                        style={
                          isPresetActive
                            ? {
                                backgroundColor: "var(--accent-muted)",
                                borderColor: "var(--accent-primary)",
                                color: "var(--accent-primary)",
                              }
                            : undefined
                        }
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Validation Warning */}
            {validationError && (
              <div
                role="alert"
                className="p-2 rounded-[var(--radius-control)] border text-[11px] flex items-center gap-1.5"
                style={{
                  backgroundColor: "var(--status-danger-muted)",
                  borderColor: "var(--status-danger)",
                  color: "var(--status-danger)",
                }}
              >
                <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <span>{validationError}</span>
              </div>
            )}
          </>
        )}

        {/* Active Specification Readout */}
        <div
          className="px-2.5 py-2 rounded-[var(--radius-card)] border flex items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <span
            className="text-[10px] uppercase font-semibold tracking-[0.06em]"
            style={{ color: "var(--text-muted)" }}
          >
            Active Spec
          </span>
          <span
            className="font-mono text-[11.5px] font-semibold truncate"
            style={{ color: "var(--accent-primary)" }}
          >
            {displayPreview()}
          </span>
        </div>
      </div>
    </div>
  );
};
