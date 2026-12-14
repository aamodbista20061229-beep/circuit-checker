import React from "react";
import { Tooltip } from "../ui/Tooltip";

export interface MeasurementAnnotationItem {
  label: string; // e.g. "V", "I", "P", "Node"
  value: string; // e.g. "5.000 V", "12.500 mA", "out"
  unit?: string;
  isStale?: boolean;
  isUnavailable?: boolean;
  tooltip?: string;
}

export interface MeasurementAnnotationProps {
  id: string;
  position: { x: number; y: number };
  items: MeasurementAnnotationItem[];
  isStale?: boolean;
  onDismiss?: () => void;
  className?: string;
  targetType: "component" | "wire" | "junction";
}

export const MeasurementAnnotation: React.FC<MeasurementAnnotationProps> = ({
  id,
  position,
  items,
  isStale = false,
  onDismiss,
  className = "",
  targetType,
}) => {
  if (items.length === 0) return null;

  return (
    <div
      data-testid={`measurement-annotation-${id}`}
      data-target-type={targetType}
      data-stale={isStale ? "true" : "false"}
      className={`absolute select-none pointer-events-auto z-20 flex flex-col items-start gap-0.5 rounded px-2 py-1 border shadow-md transition-opacity ${
        isStale ? "opacity-75" : "opacity-100"
      } ${className}`}
      style={{
        left: position.x,
        top: position.y,
        transform: "translate(-50%, -50%)",
        backgroundColor: "var(--bg-elevated)",
        borderColor: isStale ? "var(--accent-warning, #f59e0b)" : "var(--border-subtle)",
        boxShadow: "var(--shadow-panel)",
      }}
    >
      {/* Stale Header indicator */}
      {isStale && (
        <div
          data-testid={`measurement-stale-tag-${id}`}
          className="flex items-center gap-1 text-[9px] font-mono font-medium text-amber-500 uppercase tracking-wider mb-0.5"
        >
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-500" />
          <span>Stale Result</span>
        </div>
      )}

      {/* Measurement Item Rows */}
      {items.map((item, idx) => {
        const rowContent = (
          <div
            key={`meas-item-${item.label}-${idx}`}
            data-testid={`measurement-item-${item.label}`}
            className="flex items-center gap-1 text-[11px] font-mono leading-tight whitespace-nowrap text-[var(--text-primary)]"
          >
            <span className="font-semibold text-[var(--accent-primary)] text-[10px]">
              {item.label}:
            </span>
            <span className={item.isUnavailable ? "text-[var(--text-muted)] italic" : ""}>
              {item.value}
            </span>
          </div>
        );

        if (item.tooltip) {
          return (
            <Tooltip key={`meas-tip-${item.label}-${idx}`} content={item.tooltip} position="top">
              {rowContent}
            </Tooltip>
          );
        }

        return rowContent;
      })}

      {/* Dismiss Button on hover/focus if provided */}
      {onDismiss && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          data-testid={`measurement-dismiss-${id}`}
          aria-label={`Dismiss measurements for ${id}`}
          className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] flex items-center justify-center text-[8px] leading-none transition-colors"
        >
          ×
        </button>
      )}
    </div>
  );
};
