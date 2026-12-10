import React, { useState, useEffect, useRef } from "react";
import { formatFrequency, parseFrequencyString } from "../../utils/frequencyFormatting";
import { Tooltip } from "../ui/Tooltip";

export interface AcFrequencyInputProps {
  frequencyHz?: number | null;
  onChange?: (frequencyHz: number) => void;
  disabled?: boolean;
}

export const AcFrequencyInput: React.FC<AcFrequencyInputProps> = ({
  frequencyHz,
  onChange,
  disabled = false,
}) => {
  const [inputValue, setInputValue] = useState<string>(() =>
    formatFrequency(frequencyHz ?? 1000),
  );
  const [isFocused, setIsFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevPropRef = useRef(frequencyHz);

  // Sync external frequency updates when prop changes and not focused
  useEffect(() => {
    if (frequencyHz !== prevPropRef.current) {
      prevPropRef.current = frequencyHz;
      if (!isFocused) {
        setInputValue(formatFrequency(frequencyHz ?? 1000));
        setError(null);
        setWarning(null);
      }
    }
  }, [frequencyHz, isFocused]);

  const commitValue = (valueToCommit: string): boolean => {
    const trimmed = valueToCommit.trim();
    if (!trimmed) {
      // Empty input reverts to current valid frequency
      setInputValue(formatFrequency(frequencyHz ?? 1000));
      setError(null);
      setWarning(null);
      return false;
    }

    const parseResult = parseFrequencyString(trimmed);
    if (parseResult.valid && typeof parseResult.frequencyHz === "number") {
      setError(null);
      setWarning(parseResult.warning ?? null);
      setInputValue(formatFrequency(parseResult.frequencyHz));
      onChange?.(parseResult.frequencyHz);
      return true;
    } else {
      setError(parseResult.error ?? "Invalid frequency.");
      return false;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const success = commitValue(inputValue);
      if (success) {
        inputRef.current?.blur();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setInputValue(formatFrequency(frequencyHz ?? 1000));
      setError(null);
      setWarning(null);
      inputRef.current?.blur();
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    const success = commitValue(inputValue);
    if (!success) {
      // Revert to valid value on blur if invalid
      setInputValue(formatFrequency(frequencyHz ?? 1000));
      setError(null);
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    e.target.select();
  };

  const tooltipContent =
    error ??
    warning ??
    "AC Analysis Frequency (e.g. 1 kHz, 500 Hz, 2.5 MHz)";

  const tooltipSubtitle = error
    ? "Input must be a positive number with optional SI units"
    : warning
    ? "High frequency warning"
    : "Press Enter or blur to apply across circuit";

  return (
    <Tooltip content={tooltipContent} subtitle={tooltipSubtitle}>
      <div
        data-testid="toolbar-ac-frequency-container"
        className="flex items-center h-[34px] px-2 rounded-[var(--radius-control)] border transition-colors select-none"
        style={{
          backgroundColor: "var(--bg-inset, #181818)",
          borderColor: error
            ? "var(--status-danger, #ef4444)"
            : isFocused
            ? "var(--accent-primary, #3b82f6)"
            : "var(--border-subtle, #333333)",
          boxShadow: isFocused
            ? `0 0 0 1px ${error ? "var(--status-danger)" : "var(--accent-primary)"}33`
            : "none",
          opacity: disabled ? 0.6 : 1,
          cursor: disabled ? "not-allowed" : "text",
        }}
        onClick={() => {
          if (!disabled) {
            inputRef.current?.focus();
          }
        }}
      >
        <span
          className="text-[11px] font-semibold text-[var(--text-muted)] select-none mr-1.5 uppercase tracking-wider"
          aria-hidden="true"
        >
          f
        </span>
        <input
          ref={inputRef}
          data-testid="toolbar-ac-frequency-input"
          aria-label="AC Analysis Frequency"
          type="text"
          disabled={disabled}
          value={inputValue}
          onChange={(e) => {
            setInputValue(e.target.value);
            if (error) setError(null);
          }}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          className="w-20 bg-transparent text-[12px] font-mono font-medium outline-none text-left"
          style={{
            color: error
              ? "var(--status-danger, #ef4444)"
              : "var(--text-primary, #ffffff)",
          }}
        />
      </div>
    </Tooltip>
  );
};
