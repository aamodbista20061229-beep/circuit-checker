import React from "react";

export interface LivingLogoProps {
  className?: string;
  size?: number;
}

/**
 * Professional geometric mark for Circuit Builder:
 * Crisp, modern desktop-grade insignia fusing an electrical node network with an isometric prism/hexagon.
 * Recognizable at 16px, 20px, 24px and crisp on Retina/high-DPI screens.
 */
export const LivingLogo: React.FC<LivingLogoProps> = ({ className = "", size = 20 }) => {
  return (
    <div
      className={`inline-flex items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
      title="Circuit Builder"
      aria-label="Circuit Builder Logo"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full text-[var(--accent-primary)] drop-shadow-sm"
      >
        {/* Outer subtle geometric hex bounds */}
        <polygon
          points="12,2 21,7.2 21,16.8 12,22 3,16.8 3,7.2"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
          className="opacity-90"
        />

        {/* Internal circuit bridge traces */}
        <path
          d="M12 2V12M12 12L21 16.8M12 12L3 16.8"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="opacity-70"
        />

        {/* Central equipotential node */}
        <circle cx="12" cy="12" r="2.25" fill="currentColor" />

        {/* Precision satellite micro-terminals */}
        <circle cx="12" cy="2" r="1.25" fill="currentColor" />
        <circle cx="21" cy="7.2" r="1.25" fill="currentColor" />
        <circle cx="21" cy="16.8" r="1.25" fill="currentColor" />
        <circle cx="12" cy="22" r="1.25" fill="currentColor" />
        <circle cx="3" cy="16.8" r="1.25" fill="currentColor" />
        <circle cx="3" cy="7.2" r="1.25" fill="currentColor" />
      </svg>
    </div>
  );
};
