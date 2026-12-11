import React from "react";

/**
 * Global Engineering Mathematical Typography Library
 *
 * Provides consistent, accessible, high-precision mathematical notation
 * across Circuit Builder (Canvas, Layers, Properties, Toolbar, Results, Waveform Studio).
 *
 * Requirements:
 * 1. Subscripts for component designators and signals:
 *    V₁, I₁, R₁, C₁, L₁, SW₁, Vin -> V_in, Vout -> V_out, Iload -> I_load.
 * 2. Derivatives:
 *    First derivative: dv/dt, di/dt (with proper fraction layout & italic d, v, i, t)
 *    Second derivative: d²v/dt², d²i/dt²
 * 3. Powers and exponents:
 *    V², I², s², m², W/s², V/s², A/s²
 * 4. Greek and mathematical symbols:
 *    ω (omega), φ (phi), θ (theta), Δt (delta t), π (pi)
 * 5. Engineering values and units:
 *    Proper unit formatting: Ω (kΩ, MΩ), μF, mH, V, A, Hz, rad/s, W, J, VAR, VA.
 * 6. Non-destructive string conversions for clean export, title, and tooltip rendering.
 */

/**
 * Splits an identifier (e.g. "R1", "Vin", "C_filt", "SW2") into base and subscript components.
 */
export function parseSubscriptIdentifier(raw: string): { base: string; sub?: string } {
  if (!raw) return { base: "" };

  // Explicit underscore notation: C_filt, V_in, I_load, p_total
  const underscoreMatch = raw.match(/^([A-Za-z0-9]+)_([A-Za-z0-9]+)$/);
  if (underscoreMatch) {
    return { base: underscoreMatch[1], sub: underscoreMatch[2] };
  }

  // Known engineering subscripts (case-insensitive search)
  const knownSubs = [
    "peak",
    "rms",
    "load",
    "out",
    "in",
    "ref",
    "total",
    "trans",
    "reactive",
    "stored",
    "eff",
    "eq",
    "max",
    "min",
    "avg",
    "nom",
    "off",
    "on",
  ];
  for (const s of knownSubs) {
    if (raw.toLowerCase().endsWith(s) && raw.length > s.length) {
      const basePart = raw.slice(0, raw.length - s.length);
      return { base: basePart, sub: s };
    }
  }

  // Trailing digits (e.g. R1, C12, L3, VAC1, SW1, n0, n1)
  const trailingDigitsMatch = raw.match(/^([A-Za-z]+)(\d+)$/);
  if (trailingDigitsMatch) {
    return { base: trailingDigitsMatch[1], sub: trailingDigitsMatch[2] };
  }

  return { base: raw };
}

/**
 * Converts a plain-text identifier to a standard Unicode subscript representation.
 * E.g. "R1" -> "R₁", "C12" -> "C₁₂", "Vin" -> "Vᵢₙ", "Vout" -> "Vₒᵤₜ"
 */
export function formatDesignatorUnicode(raw: string): string {
  if (!raw) return "";

  const subMap: Record<string, string> = {
    "0": "₀",
    "1": "₁",
    "2": "₂",
    "3": "₃",
    "4": "₄",
    "5": "₅",
    "6": "₆",
    "7": "₇",
    "8": "₈",
    "9": "₉",
    "a": "ₐ",
    "e": "ₑ",
    "h": "ₕ",
    "i": "ᵢ",
    "j": "ⱼ",
    "k": "ₖ",
    "l": "ₗ",
    "m": "ₘ",
    "n": "ₙ",
    "o": "ₒ",
    "p": "ₚ",
    "r": "ᵣ",
    "s": "ₛ",
    "t": "ₜ",
    "u": "ᵤ",
    "v": "ᵥ",
    "x": "ₓ",
  };

  const { base, sub } = parseSubscriptIdentifier(raw);
  if (!sub) return raw;

  const unicodeSub = sub
    .toLowerCase()
    .split("")
    .map((char) => subMap[char] ?? char)
    .join("");

  return `${base}${unicodeSub}`;
}

/**
 * Returns clean plain-text Unicode formatted mathematical string (ideal for tooltips, titles, CSV export headers)
 */
export function formatMathUnicode(text: string): string {
  if (!text) return "";

  return text
    .replace(/V\/s\^2/g, "V/s²")
    .replace(/V\/s2/g, "V/s²")
    .replace(/A\/s\^2/g, "A/s²")
    .replace(/A\/s2/g, "A/s²")
    .replace(/W\/s\^2/g, "W/s²")
    .replace(/m\^2/g, "m²")
    .replace(/s\^2/g, "s²")
    .replace(/omega/gi, "ω")
    .replace(/theta/gi, "θ")
    .replace(/phi/gi, "φ")
    .replace(/delta\s*t/gi, "Δt")
    .replace(/pi/g, "π");
}

/**
 * Props for MathFormattedText
 */
export interface MathFormattedTextProps {
  children?: React.ReactNode;
  text?: string;
  className?: string;
  italicSymbol?: boolean;
}

/**
 * Component for rendering mathematical identifiers with subscripts and italic symbols.
 * E.g. <MathFormattedText text="R1" /> -> R₁ (with proper <sub>)
 * E.g. <MathFormattedText text="Vin" /> -> V_in
 */
export const MathFormattedText: React.FC<MathFormattedTextProps> = ({
  children,
  text: textProp,
  className = "",
  italicSymbol = false,
}) => {
  const content = typeof children === "string" ? children : textProp;
  if (!content) return <span className={className}>{children}</span>;

  const { base, sub } = parseSubscriptIdentifier(content);
  if (sub) {
    return (
      <span className={`inline-flex items-baseline font-sans ${className}`} aria-label={content}>
        <span aria-hidden="true" className={italicSymbol ? "italic font-serif" : ""}>{base}</span>
        <sub aria-hidden="true" className="text-[0.75em] bottom-[-0.2em] ml-0.2">{sub}</sub>
        <span className="sr-only">{content}</span>
      </span>
    );
  }

  return (
    <span className={`${italicSymbol ? "italic font-serif" : ""} ${className}`}>
      {content}
    </span>
  );
};

/**
 * Renders mathematical derivative notation:
 * - dv/dt, di/dt
 * - d²v/dt², d²i/dt²
 */
export const MathFormattedDerivative: React.FC<{
  variable: "v" | "i";
  order?: 1 | 2;
  subscript?: string;
  className?: string;
}> = ({ variable, order = 1, subscript, className = "" }) => {
  const parsed = subscript ? parseSubscriptIdentifier(subscript) : { base: "" };
  const subText = parsed.sub ? `${parsed.base}${parsed.sub}` : parsed.base;

  if (order === 2) {
    return (
      <span className={`inline-flex items-baseline font-sans ${className}`}>
        <span className="italic font-serif">d</span>
        <sup className="text-[0.7em] top-[-0.4em]">2</sup>
        <span className="italic font-serif">{variable}</span>
        {subText && <sub className="text-[0.75em] bottom-[-0.2em]">{subText}</sub>}
        <span className="mx-0.5 text-[var(--text-muted)]">/</span>
        <span className="italic font-serif">d</span>
        <span className="italic font-serif">t</span>
        <sup className="text-[0.7em] top-[-0.4em]">2</sup>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-baseline font-sans ${className}`}>
      <span className="italic font-serif">d</span>
      <span className="italic font-serif">{variable}</span>
      {subText && <sub className="text-[0.75em] bottom-[-0.2em]">{subText}</sub>}
      <span className="mx-0.5 text-[var(--text-muted)]">/</span>
      <span className="italic font-serif">d</span>
      <span className="italic font-serif">t</span>
    </span>
  );
};

/**
 * Universal mathematical signal representation:
 * Handles voltages, currents, derivatives, power, stored/transferred energy.
 */
export interface MathFormattedSignalProps {
  label: string;
  sourceName?: string;
  kind?: string;
  symbol?: string;
  className?: string;
}

export const MathFormattedSignal: React.FC<MathFormattedSignalProps> = ({
  label,
  sourceName,
  kind,
  symbol,
  className = "",
}) => {
  // First-order voltage derivative: dv/dt
  if (kind === "voltage_deriv1" || label.includes("dv/dt") || (symbol && symbol.includes("\\frac{dv"))) {
    return (
      <MathFormattedDerivative
        variable="v"
        order={1}
        subscript={sourceName}
        className={className}
      />
    );
  }

  // Second-order voltage derivative: d²v/dt²
  if (kind === "voltage_deriv2" || label.includes("d²v/dt²") || (symbol && symbol.includes("\\frac{d^2v"))) {
    return (
      <MathFormattedDerivative
        variable="v"
        order={2}
        subscript={sourceName}
        className={className}
      />
    );
  }

  // First-order current derivative: di/dt
  if (kind === "current_deriv1" || label.includes("di/dt") || (symbol && symbol.includes("\\frac{di"))) {
    return (
      <MathFormattedDerivative
        variable="i"
        order={1}
        subscript={sourceName}
        className={className}
      />
    );
  }

  // Second-order current derivative: d²i/dt²
  if (kind === "current_deriv2" || label.includes("d²i/dt²") || (symbol && symbol.includes("\\frac{d^2i"))) {
    return (
      <MathFormattedDerivative
        variable="i"
        order={2}
        subscript={sourceName}
        className={className}
      />
    );
  }

  // Standard Voltage signal: v_R1(t) or R1 Voltage
  if (kind === "voltage" || label.endsWith(" Voltage")) {
    const rawTarget = sourceName || label.replace(" Voltage", "");
    const parsed = parseSubscriptIdentifier(rawTarget);
    return (
      <span className={`inline-flex items-baseline font-sans ${className}`}>
        <span className="italic font-serif">v</span>
        {parsed.base && (
          <sub className="text-[0.75em] bottom-[-0.2em] ml-0.5">
            {parsed.base}
            {parsed.sub ? <span className="font-normal">{parsed.sub}</span> : null}
          </sub>
        )}
        <span className="text-[var(--text-muted)] ml-0.5">(<span className="italic font-serif">t</span>)</span>
      </span>
    );
  }

  // Standard Current signal: i_R1(t) or R1 Current
  if (kind === "current" || label.endsWith(" Current")) {
    const rawTarget = sourceName || label.replace(" Current", "");
    const parsed = parseSubscriptIdentifier(rawTarget);
    return (
      <span className={`inline-flex items-baseline font-sans ${className}`}>
        <span className="italic font-serif">i</span>
        {parsed.base && (
          <sub className="text-[0.75em] bottom-[-0.2em] ml-0.5">
            {parsed.base}
            {parsed.sub ? <span className="font-normal">{parsed.sub}</span> : null}
          </sub>
        )}
        <span className="text-[var(--text-muted)] ml-0.5">(<span className="italic font-serif">t</span>)</span>
      </span>
    );
  }

  // Power signal: p_R1(t) or p_total(t)
  if (kind === "power_instantaneous" || kind === "total_power" || label.includes("Power")) {
    const parsed = parseSubscriptIdentifier(sourceName || (kind === "total_power" ? "total" : ""));
    return (
      <span className={`inline-flex items-baseline font-sans ${className}`}>
        <span className="italic font-serif">p</span>
        {parsed.base && (
          <sub className="text-[0.75em] bottom-[-0.2em] ml-0.5">
            {parsed.base}
            {parsed.sub ? <span className="font-normal">{parsed.sub}</span> : null}
          </sub>
        )}
        <span className="text-[var(--text-muted)] ml-0.5">(<span className="italic font-serif">t</span>)</span>
      </span>
    );
  }

  // Stored Energy: E_C1(t), E_L1(t)
  if (kind === "energy_stored" || label.includes("Stored Energy")) {
    const parsed = parseSubscriptIdentifier(sourceName || "");
    return (
      <span className={`inline-flex items-baseline font-sans ${className}`}>
        <span className="italic font-serif">E</span>
        {parsed.base && (
          <sub className="text-[0.75em] bottom-[-0.2em] ml-0.5">
            {parsed.base}
            {parsed.sub ? <span className="font-normal">{parsed.sub}</span> : null}
          </sub>
        )}
        <span className="text-[var(--text-muted)] ml-0.5">(<span className="italic font-serif">t</span>)</span>
      </span>
    );
  }

  // Transferred Energy: E_trans(t)
  if (kind === "energy_transferred" || label.includes("Energy Transferred")) {
    const parsed = parseSubscriptIdentifier(sourceName || "");
    return (
      <span className={`inline-flex items-baseline font-sans ${className}`}>
        <span className="italic font-serif">E</span>
        <sub className="text-[0.75em] bottom-[-0.2em] ml-0.5">
          {parsed.base ? `${parsed.base},` : ""}trans
        </sub>
        <span className="text-[var(--text-muted)] ml-0.5">(<span className="italic font-serif">t</span>)</span>
      </span>
    );
  }

  // Total Reactive Energy: E_reactive(t)
  if (kind === "total_energy" || label.includes("Total Stored Reactive Energy")) {
    return (
      <span className={`inline-flex items-baseline font-sans ${className}`}>
        <span className="italic font-serif">E</span>
        <sub className="text-[0.75em] bottom-[-0.2em] ml-0.5">reactive</sub>
        <span className="text-[var(--text-muted)] ml-0.5">(<span className="italic font-serif">t</span>)</span>
      </span>
    );
  }

  // Default fallback with identifier parsing
  return <MathFormattedText text={label} className={className} />;
};

/**
 * Formats engineering units with true mathematical superscripts (e.g. V/s², A/s², Ω)
 */
export const MathFormattedUnit: React.FC<{ unit: string; className?: string }> = ({
  unit,
  className = "",
}) => {
  if (unit === "V/s²" || unit === "V/s^2" || unit === "V/s2") {
    return (
      <span className={className}>
        V/s<sup>2</sup>
      </span>
    );
  }
  if (unit === "A/s²" || unit === "A/s^2" || unit === "A/s2") {
    return (
      <span className={className}>
        A/s<sup>2</sup>
      </span>
    );
  }
  if (unit === "W/s²" || unit === "W/s^2") {
    return (
      <span className={className}>
        W/s<sup>2</sup>
      </span>
    );
  }
  return <span className={className}>{unit}</span>;
};

/**
 * Formats an engineering quantity with value, prefix, unit, and designator.
 * E.g. (designator: "R1", value: 1000, unit: "Ω") -> R₁ = 1 kΩ
 */
export const MathFormattedQuantity: React.FC<{
  designator?: string;
  valueText: string;
  className?: string;
}> = ({ designator, valueText, className = "" }) => {
  return (
    <span className={`inline-flex items-baseline gap-1 font-mono ${className}`}>
      {designator && (
        <>
          <MathFormattedText text={designator} />
          <span className="text-[var(--text-muted)]">=</span>
        </>
      )}
      <span>{valueText}</span>
    </span>
  );
};

/**
 * Clean plain-text ASCII/Unicode unit representation for exports and titles.
 */
export function getStandardUnitText(unit: string): string {
  if (!unit) return "";
  return unit
    .replace(/V\/s\^2/g, "V/s²")
    .replace(/V\/s2/g, "V/s²")
    .replace(/A\/s\^2/g, "A/s²")
    .replace(/A\/s2/g, "A/s²");
}
