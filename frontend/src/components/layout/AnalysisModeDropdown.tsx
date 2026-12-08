import React, { useState, useRef, useEffect, useId } from "react";
import type { AnalysisMode } from "../../types/workspace";

export interface AnalysisModeDropdownProps {
  analysisMode: AnalysisMode;
  onAnalysisModeChange: (mode: AnalysisMode) => void;
  disabled?: boolean;
}

interface ModeOption {
  id: AnalysisMode;
  badge: string;
  name: string;
  fullName: string;
  description: string;
  accentColor: string;
  accentBg: string;
  icon: React.ReactNode;
}

const DcWaveformIcon: React.FC<{ accentColor: string }> = ({ accentColor }) => (
  <svg
    viewBox="0 0 20 20"
    width="18"
    height="18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="analysis-mode-icon"
    aria-hidden="true"
  >
    <line
      x1="2"
      y1="14"
      x2="18"
      y2="14"
      stroke="currentColor"
      strokeOpacity="0.3"
      strokeDasharray="2 2"
      strokeWidth="1.2"
    />
    <line
      x1="2"
      y1="7"
      x2="18"
      y2="7"
      stroke={accentColor}
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

const AcWaveformIcon: React.FC<{ accentColor: string }> = ({ accentColor }) => (
  <svg
    viewBox="0 0 20 20"
    width="18"
    height="18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="analysis-mode-icon"
    aria-hidden="true"
  >
    <line
      x1="2"
      y1="10"
      x2="18"
      y2="10"
      stroke="currentColor"
      strokeOpacity="0.3"
      strokeDasharray="2 2"
      strokeWidth="1.2"
    />
    <path
      d="M 2 10 Q 6 3, 10 10 T 18 10"
      stroke={accentColor}
      strokeWidth="2"
      strokeLinecap="round"
      fill="none"
    />
  </svg>
);

const TransientWaveformIcon: React.FC<{ accentColor: string }> = ({ accentColor }) => (
  <svg
    viewBox="0 0 20 20"
    width="18"
    height="18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="analysis-mode-icon"
    aria-hidden="true"
  >
    <line
      x1="2"
      y1="16"
      x2="18"
      y2="16"
      stroke="currentColor"
      strokeOpacity="0.3"
      strokeDasharray="2 2"
      strokeWidth="1.2"
    />
    <path
      d="M 2 16 L 5 16 C 6 16, 7 6, 12 6 L 18 6"
      stroke={accentColor}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  </svg>
);

const OPTIONS: ModeOption[] = [
  {
    id: "DC",
    badge: "DC",
    name: "DC Steady-State",
    fullName: "DC — DC Steady-State",
    description: "Constant operating point & bias analysis",
    accentColor: "#00C2B2", // Teal
    accentBg: "rgba(0, 194, 178, 0.12)",
    icon: <DcWaveformIcon accentColor="#00C2B2" />,
  },
  {
    id: "AC",
    badge: "AC",
    name: "AC Steady-State",
    fullName: "AC — AC Steady-State",
    description: "Frequency-domain phasor & impedance response",
    accentColor: "#38BDF8", // Sky blue
    accentBg: "rgba(56, 189, 248, 0.12)",
    icon: <AcWaveformIcon accentColor="#38BDF8" />,
  },
  {
    id: "Transient",
    badge: "TRAN",
    name: "Transient Analysis",
    fullName: "Transient — Transient Analysis",
    description: "Time-domain waveform & step response",
    accentColor: "#A78BFA", // Violet
    accentBg: "rgba(167, 139, 250, 0.12)",
    icon: <TransientWaveformIcon accentColor="#A78BFA" />,
  },
];

export const AnalysisModeDropdown: React.FC<AnalysisModeDropdownProps> = ({
  analysisMode,
  onAnalysisModeChange,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();

  const currentOption = OPTIONS.find((o) => o.id === analysisMode) || OPTIONS[0];

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isOpen]);

  // Handle escape and keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (e.key === "Escape") {
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }

    if (!isOpen && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      setIsOpen(true);
      return;
    }

    if (isOpen) {
      const currentIndex = OPTIONS.findIndex((o) => o.id === analysisMode);

      if (e.key === "ArrowDown") {
        e.preventDefault();
        const nextIndex = (currentIndex + 1) % OPTIONS.length;
        onAnalysisModeChange(OPTIONS[nextIndex].id);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prevIndex = (currentIndex - 1 + OPTIONS.length) % OPTIONS.length;
        onAnalysisModeChange(OPTIONS[prevIndex].id);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }
  };

  const handleSelect = (mode: AnalysisMode) => {
    onAnalysisModeChange(mode);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div
      ref={containerRef}
      className="analysis-mode-dropdown-container"
      style={{ position: "relative", display: "inline-block" }}
      onKeyDown={handleKeyDown}
    >
      {/* Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        id="analysis-mode-trigger"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-label={`Analysis Mode: ${currentOption.name}`}
        disabled={disabled}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        className="analysis-mode-trigger"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          height: "36px",
          padding: "0 10px 0 8px",
          borderRadius: "var(--radius-control, 4px)",
          border: `1px solid ${isOpen ? currentOption.accentColor : "var(--border-subtle, #333333)"}`,
          background: "var(--bg-inset, #181818)",
          color: "var(--text-primary, #ffffff)",
          fontSize: "12px",
          fontWeight: 600,
          cursor: disabled ? "not-allowed" : "pointer",
          opacity: disabled ? 0.6 : 1,
          transition: "border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease",
          boxShadow: isOpen ? `0 0 0 1px ${currentOption.accentColor}33` : "none",
        }}
      >
        {/* Visual Identity Icon */}
        <span
          className="analysis-mode-trigger-icon"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: "24px",
            height: "24px",
            borderRadius: "3px",
            background: currentOption.accentBg,
          }}
        >
          {currentOption.icon}
        </span>

        {/* Selected Mode Text */}
        <span style={{ display: "flex", alignItems: "baseline", gap: "6px" }}>
          <span
            style={{
              fontSize: "10px",
              fontWeight: 700,
              letterSpacing: "0.5px",
              padding: "1px 4px",
              borderRadius: "2px",
              background: currentOption.accentBg,
              color: currentOption.accentColor,
            }}
          >
            {currentOption.badge}
          </span>
          <span style={{ color: "var(--text-primary, #ffffff)", whiteSpace: "nowrap" }}>
            {currentOption.name}
          </span>
        </span>

        {/* Chevron */}
        <svg
          viewBox="0 0 16 16"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            marginLeft: "2px",
            color: "var(--text-secondary, #999999)",
            transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 150ms cubic-bezier(0.16, 1, 0.3, 1)",
          }}
          aria-hidden="true"
        >
          <polyline points="4 6 8 10 12 6" />
        </svg>
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Select Analysis Mode"
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            right: 0,
            width: "280px",
            backgroundColor: "var(--bg-elevated, #252525)",
            border: "1px solid var(--border-subtle, #383838)",
            borderRadius: "var(--radius-card, 8px)",
            boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)",
            padding: "4px",
            zIndex: 100,
            animation: "analysis-dropdown-fade 120ms cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          {OPTIONS.map((option) => {
            const isSelected = option.id === analysisMode;
            return (
              <div
                key={option.id}
                role="option"
                aria-selected={isSelected}
                tabIndex={0}
                onClick={() => handleSelect(option.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleSelect(option.id);
                  }
                }}
                className={`analysis-mode-option ${isSelected ? "selected" : ""}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "8px 10px",
                  borderRadius: "var(--radius-control, 4px)",
                  cursor: "pointer",
                  backgroundColor: isSelected ? option.accentBg : "transparent",
                  borderLeft: isSelected ? `3px solid ${option.accentColor}` : "3px solid transparent",
                  transition: "background-color 100ms ease",
                  outline: "none",
                }}
              >
                {/* Mode Icon */}
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "28px",
                    height: "28px",
                    borderRadius: "4px",
                    background: isSelected ? "rgba(0, 0, 0, 0.2)" : option.accentBg,
                    flexShrink: 0,
                  }}
                >
                  {option.icon}
                </span>

                {/* Details */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: isSelected ? option.accentColor : "var(--text-primary, #ffffff)",
                    }}
                  >
                    <span>{option.fullName}</span>
                  </div>
                  <div
                    style={{
                      fontSize: "11px",
                      color: "var(--text-secondary, #999999)",
                      marginTop: "2px",
                      lineHeight: "1.3",
                    }}
                  >
                    {option.description}
                  </div>
                </div>

                {/* Selected Checkmark */}
                {isSelected && (
                  <svg
                    viewBox="0 0 16 16"
                    width="14"
                    height="14"
                    fill="none"
                    stroke={option.accentColor}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ flexShrink: 0 }}
                    aria-hidden="true"
                  >
                    <polyline points="3 8 6 11 13 4" />
                  </svg>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
