import React, { useCallback, useRef, useState } from "react";

export interface DockSplitterProps {
  orientation: "horizontal" | "vertical";
  size: number;
  minSize?: number;
  maxSize?: number;
  onResize: (newSize: number) => void;
  id?: string;
  ariaControls?: string;
  className?: string;
}

export const DockSplitter: React.FC<DockSplitterProps> = ({
  orientation,
  size,
  minSize = 160,
  maxSize = 600,
  onResize,
  id = "dock-splitter",
  ariaControls = "workspace-dock",
  className = "",
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ startPos: number; startSize: number } | null>(null);

  const clampSize = useCallback(
    (val: number) => Math.max(minSize, Math.min(maxSize, Math.round(val))),
    [minSize, maxSize],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      startPos: orientation === "horizontal" ? e.clientY : e.clientX,
      startSize: size,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    // For bottom dock (horizontal): moving up (-Y) increases dock height
    // For right dock (vertical): moving left (-X) increases dock width
    const currentPos = orientation === "horizontal" ? e.clientY : e.clientX;
    const delta = dragStartRef.current.startPos - currentPos;
    const nextSize = clampSize(dragStartRef.current.startSize + delta);
    if (nextSize !== size) {
      onResize(nextSize);
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignored
      }
      dragStartRef.current = null;
      setIsDragging(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 20 : 10;
    if (orientation === "horizontal") {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        onResize(clampSize(size + step));
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        onResize(clampSize(size - step));
      } else if (e.key === "Home") {
        e.preventDefault();
        onResize(minSize);
      } else if (e.key === "End") {
        e.preventDefault();
        onResize(maxSize);
      }
    } else {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onResize(clampSize(size + step));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onResize(clampSize(size - step));
      } else if (e.key === "Home") {
        e.preventDefault();
        onResize(minSize);
      } else if (e.key === "End") {
        e.preventDefault();
        onResize(maxSize);
      }
    }
  };

  const isHoriz = orientation === "horizontal";

  return (
    <div
      id={id}
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label="Results Dock Resize Handle"
      aria-controls={ariaControls}
      aria-valuenow={size}
      aria-valuemin={minSize}
      aria-valuemax={maxSize}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onKeyDown={handleKeyDown}
      data-testid="dock-splitter"
      className={`
        relative select-none shrink-0 z-30 outline-none group
        ${isHoriz ? "w-full h-2 -mt-1 cursor-row-resize" : "h-full w-2 -ml-1 cursor-col-resize"}
        ${className}
      `}
      style={{
        touchAction: "none",
      }}
    >
      <div
        className={`
          absolute bg-transparent transition-colors duration-150
          group-hover:bg-[var(--accent-primary)] group-active:bg-[var(--accent-primary)]
          ${isDragging ? "bg-[var(--accent-primary)]" : ""}
          ${isHoriz ? "inset-x-0 top-1/2 -translate-y-1/2 h-0.5" : "inset-y-0 left-1/2 -translate-x-1/2 w-0.5"}
        `}
      />
    </div>
  );
};
