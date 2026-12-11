import React from "react";
import { ComponentType } from "../../types/workspace";

interface SymbolProps {
  className?: string;
  strokeColor?: string;
}

export interface SymbolLead {
  x: number;
  y: number;
}

export interface SymbolGeometry {
  viewBoxWidth: number;
  viewBoxHeight: number;
  /** Lead tips in the symbol's own viewBox coordinates. */
  leads: SymbolLead[];
}

/**
 * Symbols are authored in the exact pixel space of their React Flow node.
 *
 * A two-terminal component node is 80x40 and a ground node is 40x40. Keeping
 * the SVG viewBox identical to those dimensions gives a 1:1 mapping, so a lead
 * tip authored at x=0 / x=width lands exactly on the corresponding `<Handle>`
 * centre. This avoids the horizontal inset that occurred when a 64x36 viewBox
 * was letterboxed into an 80x40 node.
 */
const TWO_TERMINAL_WIDTH = 80;
const TWO_TERMINAL_HEIGHT = 40;
const TWO_TERMINAL_MID_Y = TWO_TERMINAL_HEIGHT / 2;
const GROUND_WIDTH = 40;
const GROUND_HEIGHT = 40;

export const SYMBOL_GEOMETRY: Record<ComponentType, SymbolGeometry> = {
  RESISTOR: {
    viewBoxWidth: TWO_TERMINAL_WIDTH,
    viewBoxHeight: TWO_TERMINAL_HEIGHT,
    leads: [
      { x: 0, y: TWO_TERMINAL_MID_Y },
      { x: TWO_TERMINAL_WIDTH, y: TWO_TERMINAL_MID_Y },
    ],
  },
  INDUCTOR: {
    viewBoxWidth: TWO_TERMINAL_WIDTH,
    viewBoxHeight: TWO_TERMINAL_HEIGHT,
    leads: [
      { x: 0, y: TWO_TERMINAL_MID_Y },
      { x: TWO_TERMINAL_WIDTH, y: TWO_TERMINAL_MID_Y },
    ],
  },
  CAPACITOR: {
    viewBoxWidth: TWO_TERMINAL_WIDTH,
    viewBoxHeight: TWO_TERMINAL_HEIGHT,
    leads: [
      { x: 0, y: TWO_TERMINAL_MID_Y },
      { x: TWO_TERMINAL_WIDTH, y: TWO_TERMINAL_MID_Y },
    ],
  },
  DC_VOLTAGE_SOURCE: {
    viewBoxWidth: TWO_TERMINAL_WIDTH,
    viewBoxHeight: TWO_TERMINAL_HEIGHT,
    leads: [
      { x: 0, y: TWO_TERMINAL_MID_Y },
      { x: TWO_TERMINAL_WIDTH, y: TWO_TERMINAL_MID_Y },
    ],
  },
  AC_VOLTAGE_SOURCE: {
    viewBoxWidth: TWO_TERMINAL_WIDTH,
    viewBoxHeight: TWO_TERMINAL_HEIGHT,
    leads: [
      { x: 0, y: TWO_TERMINAL_MID_Y },
      { x: TWO_TERMINAL_WIDTH, y: TWO_TERMINAL_MID_Y },
    ],
  },
  DC_CURRENT_SOURCE: {
    viewBoxWidth: TWO_TERMINAL_WIDTH,
    viewBoxHeight: TWO_TERMINAL_HEIGHT,
    leads: [
      { x: 0, y: TWO_TERMINAL_MID_Y },
      { x: TWO_TERMINAL_WIDTH, y: TWO_TERMINAL_MID_Y },
    ],
  },
  AC_CURRENT_SOURCE: {
    viewBoxWidth: TWO_TERMINAL_WIDTH,
    viewBoxHeight: TWO_TERMINAL_HEIGHT,
    leads: [
      { x: 0, y: TWO_TERMINAL_MID_Y },
      { x: TWO_TERMINAL_WIDTH, y: TWO_TERMINAL_MID_Y },
    ],
  },
  SWITCH: {
    viewBoxWidth: TWO_TERMINAL_WIDTH,
    viewBoxHeight: TWO_TERMINAL_HEIGHT,
    leads: [
      { x: 0, y: TWO_TERMINAL_MID_Y },
      { x: TWO_TERMINAL_WIDTH, y: TWO_TERMINAL_MID_Y },
    ],
  },
  GROUND: {
    viewBoxWidth: GROUND_WIDTH,
    viewBoxHeight: GROUND_HEIGHT,
    leads: [{ x: GROUND_WIDTH / 2, y: 0 }],
  },
};

interface SymbolFrameProps extends SymbolProps {
  type: ComponentType;
  children: React.ReactNode;
}

const SymbolFrame: React.FC<SymbolFrameProps> = ({
  type,
  children,
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => {
  const geometry = SYMBOL_GEOMETRY[type];
  return (
    <svg
      viewBox={`0 0 ${geometry.viewBoxWidth} ${geometry.viewBoxHeight}`}
      // Leads and terminal dots sit exactly on the viewBox edge. Without
      // overflow="visible" the outer half of each stroke/dot would be clipped.
      overflow="visible"
      className={className}
      fill="none"
      stroke={strokeColor}
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {geometry.leads.map((lead, index) => (
        <circle
          key={`lead-${index}`}
          cx={lead.x}
          cy={lead.y}
          r="2"
          fill={strokeColor}
          stroke="none"
        />
      ))}
      {children}
    </svg>
  );
};

const GROUND_LEAD = SYMBOL_GEOMETRY.GROUND.leads[0];

export const ResistorSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <SymbolFrame type="RESISTOR" className={className} strokeColor={strokeColor}>
    <line x1={0} y1={20} x2={24} y2={20} />
    <polyline points="24,20 27.5,12 33.5,28 39.5,12 45.5,28 51.5,12 56,20" />
    <line x1={56} y1={20} x2={80} y2={20} />
  </SymbolFrame>
);

export const InductorSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <SymbolFrame type="INDUCTOR" className={className} strokeColor={strokeColor}>
    <line x1={0} y1={20} x2={20} y2={20} />
    <path d="M 20,20 A 5,6 0 0,1 30,20 A 5,6 0 0,1 40,20 A 5,6 0 0,1 50,20 A 5,6 0 0,1 60,20" />
    <line x1={60} y1={20} x2={80} y2={20} />
  </SymbolFrame>
);

export const CapacitorSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <SymbolFrame type="CAPACITOR" className={className} strokeColor={strokeColor}>
    <line x1={0} y1={20} x2={35} y2={20} />
    <line x1={35} y1={10} x2={35} y2={30} strokeWidth="2.2" />
    <line x1={45} y1={10} x2={45} y2={30} strokeWidth="2.2" />
    <line x1={45} y1={20} x2={80} y2={20} />
  </SymbolFrame>
);

export const DCVoltageSourceSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <SymbolFrame type="DC_VOLTAGE_SOURCE" className={className} strokeColor={strokeColor}>
    <line x1={0} y1={20} x2={27} y2={20} />
    <circle cx={40} cy={20} r={13} />
    <line x1={33.5} y1={20} x2={37.5} y2={20} strokeWidth="1.6" />
    <line x1={35.5} y1={18} x2={35.5} y2={22} strokeWidth="1.6" />
    <line x1={42.5} y1={20} x2={46.5} y2={20} strokeWidth="1.6" />
    <line x1={53} y1={20} x2={80} y2={20} />
  </SymbolFrame>
);

export const ACVoltageSourceSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <SymbolFrame type="AC_VOLTAGE_SOURCE" className={className} strokeColor={strokeColor}>
    <line x1={0} y1={20} x2={27} y2={20} />
    <circle cx={40} cy={20} r={13} />
    <path d="M 34,20 C 34,15 37,15 40,20 C 43,25 46,25 46,20" strokeWidth="1.75" />
    <line x1={53} y1={20} x2={80} y2={20} />
  </SymbolFrame>
);

export const DCCurrentSourceSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <SymbolFrame type="DC_CURRENT_SOURCE" className={className} strokeColor={strokeColor}>
    <line x1={0} y1={20} x2={27} y2={20} />
    <circle cx={40} cy={20} r={13} />
    <line x1={33} y1={20} x2={47} y2={20} strokeWidth="1.6" />
    <polyline points="43,16 47,20 43,24" strokeWidth="1.6" fill="none" />
    <line x1={53} y1={20} x2={80} y2={20} />
  </SymbolFrame>
);

export const ACCurrentSourceSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <SymbolFrame type="AC_CURRENT_SOURCE" className={className} strokeColor={strokeColor}>
    <line x1={0} y1={20} x2={27} y2={20} />
    <circle cx={40} cy={20} r={13} />
    <line x1={33} y1={17} x2={47} y2={17} strokeWidth="1.5" />
    <polyline points="43,14 47,17 43,20" strokeWidth="1.5" fill="none" />
    <path d="M 35,24 C 35,21 38,21 40,24 C 42,27 45,27 45,24" strokeWidth="1.5" />
    <line x1={53} y1={20} x2={80} y2={20} />
  </SymbolFrame>
);

export const GroundSymbol: React.FC<SymbolProps> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
}) => (
  <SymbolFrame type="GROUND" className={className} strokeColor={strokeColor}>
    <line x1={GROUND_LEAD.x} y1={GROUND_LEAD.y} x2={20} y2={18} />
    <line x1={6} y1={18} x2={34} y2={18} strokeWidth="2.2" />
    <line x1={11} y1={23} x2={29} y2={23} strokeWidth="2.0" />
    <line x1={16} y1={28} x2={24} y2={28} strokeWidth="1.8" />
  </SymbolFrame>
);

export const SwitchSymbol: React.FC<SymbolProps & { isClosed?: boolean }> = ({
  className = "w-12 h-7",
  strokeColor = "currentColor",
  isClosed = false,
}) => (
  <SymbolFrame type="SWITCH" className={className} strokeColor={strokeColor}>
    {/* Left lead */}
    <line x1={0} y1={20} x2={28} y2={20} />
    <circle cx={28} cy={20} r={2.5} fill="none" strokeWidth="1.8" />
    {/* Right lead */}
    <circle cx={52} cy={20} r={2.5} fill="none" strokeWidth="1.8" />
    <line x1={52} y1={20} x2={80} y2={20} />
    {/* Switch arm: inclined if open, bridging if closed */}
    {isClosed ? (
      <line x1={28} y1={20} x2={52} y2={20} strokeWidth="2" />
    ) : (
      <line x1={28} y1={20} x2={50} y2={10} strokeWidth="2" />
    )}
  </SymbolFrame>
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
    case "SWITCH":
      return <SwitchSymbol className={className} strokeColor={strokeColor} />;
    default:
      return null;
  }
};
