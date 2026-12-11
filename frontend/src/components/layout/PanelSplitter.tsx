import React, { useCallback, useRef, useState } from "react";

export interface PanelSplitterProps {
  width: number;
  minWidth?: number;
  maxWidth?: number;
  onResize: (newWidth: number) => void;
  id?: string;
  ariaLabel?: string;
  ariaControls?: string;
  className?: string;
}

export const PanelSplitter: React.FC<PanelSplitterProps> = ({
  width,
  minWidth = 240,
  maxWidth = 420,
  onResize,
  id = "sidebar-splitter",
  ariaLabel = "Sidebar Resize Handle",
  ariaControls = "workspace-sidebar",
  className = "",
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const clampWidth = useCallback(
    (val: number) => Math.max(minWidth, Math.min(maxWidth, Math.round(val))),
    [minWidth, maxWidth],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only primary button
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      startX: e.clientX,
      startWidth: width,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const deltaX = e.clientX - dragStartRef.current.startX;
    const nextWidth = clampWidth(dragStartRef.current.startWidth + deltaX);
    if (nextWidth !== width) {
      onResize(nextWidth);
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Element may have lost pointer capture already
      }
      dragStartRef.current = null;
      setIsDragging(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 20 : 10;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onResize(clampWidth(width - step));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onResize(clampWidth(width + step));
    } else if (e.key === "Home") {
      e.preventDefault();
      onResize(minWidth);
    } else if (e.key === "End") {
      e.preventDefault();
      onResize(maxWidth);
    }
  };

  return (
    <div
      id={id}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={ariaLabel}
      aria-controls={ariaControls}
      aria-valuenow={width}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onKeyDown={handleKeyDown}
      className={`
        relative select-none cursor-col-resize shrink-0 z-30 outline-none
        w-2 -ml-1 transition-colors duration-150 group
        ${className}
      `}
      style={{
        touchAction: "none",
      }}
    >
      {/* Invisible divider line in the center of the hit target (preserves clean flush border between sidebar and workspace) */}
      <div
        className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-transparent"
      />
    </div>
  );
};
