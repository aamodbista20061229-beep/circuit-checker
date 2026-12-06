import React, { useLayoutEffect, useRef, useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";

export type TooltipPosition = "top" | "bottom" | "left" | "right" | "top-left" | "top-right";

interface TooltipProps {
  content: string;
  subtitle?: string;
  shortcut?: string;
  position?: TooltipPosition;
  children: React.ReactNode;
  disabled?: boolean;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  subtitle,
  shortcut,
  position = "bottom",
  children,
  disabled = false,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hideTooltip = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setIsVisible(false);
    setCoords(null);
  }, []);

  const handleMouseEnter = () => {
    if (disabled) return;
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      setIsVisible(true);
    }, 240);
  };

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    };
  }, []);

  // Dismiss on Escape, scroll, or viewport resize
  useEffect(() => {
    if (!isVisible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hideTooltip();
    };
    const handleViewportChange = () => hideTooltip();

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [isVisible, hideTooltip]);

  // Compute viewport-safe 2D coordinates across all 4 edges and corners
  useLayoutEffect(() => {
    if (!isVisible || !triggerRef.current || !tooltipRef.current) return;

    const triggerRect = triggerRef.current.getBoundingClientRect();
    const tooltipRect = tooltipRef.current.getBoundingClientRect();
    const padding = 10;
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let top = 0;
    let left = 0;

    if (position === "left" || position === "right") {
      // Vertically center alongside trigger
      top = triggerRect.top + (triggerRect.height - tooltipRect.height) / 2;

      if (position === "left") {
        left = triggerRect.left - tooltipRect.width - gap;
        if (left < padding && triggerRect.right + tooltipRect.width + gap <= vw - padding) {
          left = triggerRect.right + gap;
        }
      } else {
        left = triggerRect.right + gap;
        if (left + tooltipRect.width > vw - padding && triggerRect.left - tooltipRect.width - gap >= padding) {
          left = triggerRect.left - tooltipRect.width - gap;
        }
      }
    } else {
      // Top / Bottom / Top-Left / Top-Right
      if (position === "top" || position === "top-left" || position === "top-right") {
        top = triggerRect.top - tooltipRect.height - gap;
        if (top < padding && triggerRect.bottom + tooltipRect.height + gap <= vh - padding) {
          top = triggerRect.bottom + gap;
        }
      } else {
        top = triggerRect.bottom + gap;
        if (top + tooltipRect.height > vh - padding && triggerRect.top - tooltipRect.height - gap >= padding) {
          top = triggerRect.top - tooltipRect.height - gap;
        }
      }

      if (position === "top-left") {
        left = triggerRect.right - tooltipRect.width;
      } else if (position === "top-right") {
        left = triggerRect.left;
      } else {
        left = triggerRect.left + (triggerRect.width - tooltipRect.width) / 2;
      }
    }

    // Clamp both axes cleanly inside viewport padding
    const maxLeft = Math.max(padding, vw - tooltipRect.width - padding);
    const maxTop = Math.max(padding, vh - tooltipRect.height - padding);
    left = Math.max(padding, Math.min(maxLeft, left));
    top = Math.max(padding, Math.min(maxTop, top));

    setCoords({ top, left });
  }, [isVisible, position, content, subtitle, shortcut]);

  if (disabled) {
    return <>{children}</>;
  }

  const tooltipElement =
    isVisible && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            className="fixed z-[9999] pointer-events-none max-w-[260px] px-2.5 py-1.5 border select-none"
            style={{
              top: coords ? `${coords.top}px` : "-9999px",
              left: coords ? `${coords.left}px` : "-9999px",
              opacity: coords ? 1 : 0,
              transform: coords ? "translateY(0)" : "translateY(2px)",
              transition: "opacity 130ms ease-out, transform 130ms ease-out",
              borderRadius: "var(--radius-control)",
              backgroundColor: "var(--tooltip-bg)",
              borderColor: "var(--tooltip-border)",
              color: "var(--tooltip-text)",
              boxShadow: "var(--shadow-tooltip)",
            }}
          >
            <div className="flex items-center gap-2 text-[11px] font-medium leading-tight">
              <span className="truncate">{content}</span>
              {shortcut && (
                <kbd
                  className="px-1.5 py-0.5 rounded text-[10px] font-mono border shrink-0 leading-none"
                  style={{
                    backgroundColor: "var(--tooltip-kbd-bg)",
                    borderColor: "var(--tooltip-kbd-border)",
                    color: "var(--tooltip-kbd-text)",
                  }}
                >
                  {shortcut}
                </kbd>
              )}
            </div>
            {subtitle && (
              <div
                className="text-[10px] font-mono mt-1 leading-snug break-words"
                style={{ color: "var(--tooltip-subtitle)" }}
              >
                {subtitle}
              </div>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={triggerRef}
      className="relative inline-flex items-center"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={hideTooltip}
      onMouseDown={hideTooltip}
      onFocus={() => {
        if (!disabled) setIsVisible(true);
      }}
      onBlur={hideTooltip}
    >
      {children}
      {tooltipElement}
    </div>
  );
};
