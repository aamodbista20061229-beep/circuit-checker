import React from "react";
import { useViewport } from "@xyflow/react";
import {
  calculateDotPattern,
  getDotVisibilityAndRadius,
  SCHEMATIC_GRID_SIZE,
  SCHEMATIC_MAJOR_GRID,
} from "../../utils/canvasGeometry";

interface DotGridBackgroundProps {
  showGrid?: boolean;
}

export const DotGridBackground: React.FC<DotGridBackgroundProps> = ({
  showGrid = true,
}) => {
  const viewport = useViewport();

  if (!showGrid) return null;

  const minorPattern = calculateDotPattern(viewport, SCHEMATIC_GRID_SIZE);
  const majorPattern = calculateDotPattern(viewport, SCHEMATIC_MAJOR_GRID);
  const { minorOpacity, minorRadius, majorRadius, showMinor } =
    getDotVisibilityAndRadius(viewport.zoom);

  return (
    <svg
      data-testid="dot-grid-background"
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
      style={{ zIndex: 0 }}
    >
      <defs>
        {showMinor && (
          <pattern
            id="cb-minor-dots"
            x={minorPattern.originX}
            y={minorPattern.originY}
            width={minorPattern.spacing}
            height={minorPattern.spacing}
            patternUnits="userSpaceOnUse"
          >
            <circle
              cx={minorPattern.dotCenterX}
              cy={minorPattern.dotCenterY}
              r={minorRadius}
              fill="var(--canvas-dot-minor, var(--grid-minor))"
              opacity={minorOpacity}
            />
          </pattern>
        )}
        <pattern
          id="cb-major-dots"
          x={majorPattern.originX}
          y={majorPattern.originY}
          width={majorPattern.spacing}
          height={majorPattern.spacing}
          patternUnits="userSpaceOnUse"
        >
          <circle
            cx={majorPattern.dotCenterX}
            cy={majorPattern.dotCenterY}
            r={majorRadius}
            fill="var(--canvas-dot-major, var(--grid-major))"
          />
        </pattern>
      </defs>

      {showMinor && (
        <rect
          data-testid="minor-dots-rect"
          width="100%"
          height="100%"
          fill="url(#cb-minor-dots)"
        />
      )}
      <rect
        data-testid="major-dots-rect"
        width="100%"
        height="100%"
        fill="url(#cb-major-dots)"
      />
    </svg>
  );
};
