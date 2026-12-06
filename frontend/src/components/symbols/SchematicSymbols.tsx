import React from "react";
import { ComponentType } from "../../types/workspace";

interface SymbolProps {
  className?: string;
  strokeColor?: string;
}

export const ResistorSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <svg
    viewBox="0 0 64 36"
    className={className}
    fill="none"
    stroke={strokeColor}
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="4" cy="18" r="2" fill={strokeColor} stroke="none" />
    <line x1="6" y1="18" x2="16" y2="18" />
    <polyline points="16,18 19.5,10 25.5,26 31.5,10 37.5,26 43.5,10 48,18" />
    <line x1="48" y1="18" x2="58" y2="18" />
    <circle cx="60" cy="18" r="2" fill={strokeColor} stroke="none" />
  </svg>
);

export const InductorSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <svg
    viewBox="0 0 64 36"
    className={className}
    fill="none"
    stroke={strokeColor}
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="4" cy="18" r="2" fill={strokeColor} stroke="none" />
    <line x1="6" y1="18" x2="14" y2="18" />
    <path d="M 14,18 A 4.5,5.5 0 0,1 23,18 A 4.5,5.5 0 0,1 32,18 A 4.5,5.5 0 0,1 41,18 A 4.5,5.5 0 0,1 50,18" />
    <line x1="50" y1="18" x2="58" y2="18" />
    <circle cx="60" cy="18" r="2" fill={strokeColor} stroke="none" />
  </svg>
);

export const CapacitorSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <svg
    viewBox="0 0 64 36"
    className={className}
    fill="none"
    stroke={strokeColor}
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="4" cy="18" r="2" fill={strokeColor} stroke="none" />
    <line x1="6" y1="18" x2="27" y2="18" />
    <line x1="27" y1="8" x2="27" y2="28" strokeWidth="2.2" />
    <line x1="37" y1="8" x2="37" y2="28" strokeWidth="2.2" />
    <line x1="37" y1="18" x2="58" y2="18" />
    <circle cx="60" cy="18" r="2" fill={strokeColor} stroke="none" />
  </svg>
);

export const DCVoltageSourceSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <svg
    viewBox="0 0 64 36"
    className={className}
    fill="none"
    stroke={strokeColor}
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="4" cy="18" r="2" fill={strokeColor} stroke="none" />
    <line x1="6" y1="18" x2="20" y2="18" />
    <circle cx="32" cy="18" r="12" />
    <line x1="25.5" y1="18" x2="29.5" y2="18" strokeWidth="1.6" />
    <line x1="27.5" y1="16" x2="27.5" y2="20" strokeWidth="1.6" />
    <line x1="34.5" y1="18" x2="38.5" y2="18" strokeWidth="1.6" />
    <line x1="44" y1="18" x2="58" y2="18" />
    <circle cx="60" cy="18" r="2" fill={strokeColor} stroke="none" />
  </svg>
);

export const ACVoltageSourceSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <svg
    viewBox="0 0 64 36"
    className={className}
    fill="none"
    stroke={strokeColor}
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="4" cy="18" r="2" fill={strokeColor} stroke="none" />
    <line x1="6" y1="18" x2="20" y2="18" />
    <circle cx="32" cy="18" r="12" />
    <path d="M 26,18 C 26,13 29,13 32,18 C 35,23 38,23 38,18" strokeWidth="1.75" />
    <line x1="44" y1="18" x2="58" y2="18" />
    <circle cx="60" cy="18" r="2" fill={strokeColor} stroke="none" />
  </svg>
);

export const DCCurrentSourceSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <svg
    viewBox="0 0 64 36"
    className={className}
    fill="none"
    stroke={strokeColor}
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="4" cy="18" r="2" fill={strokeColor} stroke="none" />
    <line x1="6" y1="18" x2="20" y2="18" />
    <circle cx="32" cy="18" r="12" />
    <line x1="25" y1="18" x2="39" y2="18" strokeWidth="1.6" />
    <polyline points="35,14 39,18 35,22" strokeWidth="1.6" fill="none" />
    <line x1="44" y1="18" x2="58" y2="18" />
    <circle cx="60" cy="18" r="2" fill={strokeColor} stroke="none" />
  </svg>
);

export const ACCurrentSourceSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <svg
    viewBox="0 0 64 36"
    className={className}
    fill="none"
    stroke={strokeColor}
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="4" cy="18" r="2" fill={strokeColor} stroke="none" />
    <line x1="6" y1="18" x2="20" y2="18" />
    <circle cx="32" cy="18" r="12" />
    <line x1="25" y1="15" x2="39" y2="15" strokeWidth="1.5" />
    <polyline points="35,12 39,15 35,18" strokeWidth="1.5" fill="none" />
    <path d="M 27,22 C 27,19 30,19 32,22 C 34,25 37,25 37,22" strokeWidth="1.5" />
    <line x1="44" y1="18" x2="58" y2="18" />
    <circle cx="60" cy="18" r="2" fill={strokeColor} stroke="none" />
  </svg>
);

export const GroundSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <svg
    viewBox="0 0 64 36"
    className={className}
    fill="none"
    stroke={strokeColor}
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="32" cy="4" r="2" fill={strokeColor} stroke="none" />
    <line x1="32" y1="6" x2="32" y2="18" />
    <line x1="18" y1="18" x2="46" y2="18" strokeWidth="2.2" />
    <line x1="23" y1="23" x2="41" y2="23" strokeWidth="2.0" />
    <line x1="28" y1="28" x2="36" y2="28" strokeWidth="1.8" />
  </svg>
);

export const SchematicSymbol: React.FC<{
  type: ComponentType;
  className?: string;
  strokeColor?: string;
}> = ({ type, className, strokeColor }) => {
  switch (type) {
    case "RESISTOR":
      return <ResistorSymbol className={className} strokeColor={strokeColor} />;
    case "INDUCTOR":
      return <InductorSymbol className={className} strokeColor={strokeColor} />;
    case "CAPACITOR":
      return <CapacitorSymbol className={className} strokeColor={strokeColor} />;
    case "DC_VOLTAGE_SOURCE":
      return <DCVoltageSourceSymbol className={className} strokeColor={strokeColor} />;
    case "AC_VOLTAGE_SOURCE":
      return <ACVoltageSourceSymbol className={className} strokeColor={strokeColor} />;
    case "DC_CURRENT_SOURCE":
      return <DCCurrentSourceSymbol className={className} strokeColor={strokeColor} />;
    case "AC_CURRENT_SOURCE":
      return <ACCurrentSourceSymbol className={className} strokeColor={strokeColor} />;
    case "GROUND":
      return <GroundSymbol className={className} strokeColor={strokeColor} />;
    default:
      return null;
  }
};
