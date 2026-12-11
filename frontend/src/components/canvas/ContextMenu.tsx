import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clampMenuPosition } from "../../utils/canvasGeometry";

export interface ContextMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: (restoreFocus?: boolean) => void;
  anchorElement?: HTMLElement | null;
}

export interface ComponentMenuActions {
  onEditParameters: () => void;
  onRotateCW: () => void;
  onRotateCCW: () => void;
  onDelete: () => void;
}

export function buildComponentMenuItems(
  actions: ComponentMenuActions,
): ContextMenuItem[] {
  return [
    {
      id: "component-edit-parameters",
      label: "Edit Parameter",
      shortcut: "E",
      onSelect: actions.onEditParameters,
    },
    {
      id: "component-rotate-cw",
      label: "Rotate CW",
      shortcut: "R",
      onSelect: actions.onRotateCW,
    },
    {
      id: "component-rotate-ccw",
      label: "Rotate CCW",
      shortcut: "Shift+R",
      onSelect: actions.onRotateCCW,
    },
    {
      id: "component-delete",
      label: "Delete",
      shortcut: "Del",
      danger: true,
      onSelect: actions.onDelete,
    },
  ];
}

export function buildJunctionMenuItems(actions: {
  onDelete: () => void;
}): ContextMenuItem[] {
  return [
    {
      id: "junction-delete",
      label: "Delete Junction",
      shortcut: "Del",
      danger: true,
      onSelect: actions.onDelete,
    },
  ];
}

export function buildWireMenuItems(actions: {
  onInsertJunction: () => void;
  onDelete: () => void;
}): ContextMenuItem[] {
  return [
    {
      id: "wire-insert-junction",
      label: "Insert Junction",
      onSelect: actions.onInsertJunction,
    },
    {
      id: "wire-delete",
      label: "Delete Wire",
      shortcut: "Del",
      danger: true,
      onSelect: actions.onDelete,
    },
  ];
}

export function buildMultiSelectionMenuItems(actions: {
  onCreateGroup?: () => void;
  onUngroup?: () => void;
  onDeleteSelected: () => void;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];

  if (actions.onCreateGroup) {
    items.push({
      id: "selection-create-group",
      label: "Group Selection",
      shortcut: "Ctrl+G",
      onSelect: actions.onCreateGroup,
    });
  }

  if (actions.onUngroup) {
    items.push({
      id: "selection-ungroup",
      label: "Ungroup",
      shortcut: "Ctrl+Shift+G",
      onSelect: actions.onUngroup,
    });
  }

  items.push({
    id: "selection-delete",
    label: "Delete Selected",
    shortcut: "Del",
    danger: true,
    onSelect: actions.onDeleteSelected,
  });

  return items;
}

export function buildCanvasMenuItems(actions: {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onFitView: () => void;
  onSelectAll?: () => void;
}): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];

  if (actions.onSelectAll) {
    items.push({
      id: "canvas-select-all",
      label: "Select All",
      onSelect: actions.onSelectAll,
    });
  }

  items.push(
    {
      id: "canvas-undo",
      label: "Undo",
      shortcut: "Ctrl+Z",
      disabled: !actions.canUndo,
      onSelect: actions.onUndo,
    },
    {
      id: "canvas-redo",
      label: "Redo",
      shortcut: "Ctrl+Y",
      disabled: !actions.canRedo,
      onSelect: actions.onRedo,
    },
    {
      id: "canvas-fit-view",
      label: "Fit View",
      onSelect: actions.onFitView,
    },
  );

  return items;
}

function getEnabledIndices(items: ContextMenuItem[]): number[] {
  return items.reduce<number[]>((indices, item, index) => {
    if (!item.disabled) indices.push(index);
    return indices;
  }, []);
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  items,
  onClose,
  anchorElement,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const restoreFocusRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [position, setPosition] = useState({ x, y });
  const [measured, setMeasured] = useState(false);

  // Measure and clamp before paint so the menu never overflows the viewport.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    setPosition(
      clampMenuPosition(
        x,
        y,
        rect.width,
        rect.height,
        window.innerWidth,
        window.innerHeight,
      ),
    );
    setMeasured(true);
  }, [x, y]);

  // Capture the opener (prefer explicit anchorElement if provided, else document.activeElement) and move focus to first action.
  useEffect(() => {
    previousFocusRef.current =
      anchorElement && anchorElement.isConnected
        ? anchorElement
        : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const enabled = getEnabledIndices(items);
    if (enabled.length > 0) {
      itemRefs.current[enabled[0]]?.focus();
    } else {
      menuRef.current?.focus();
    }

    return () => {
      if (restoreFocusRef.current) {
        const target = previousFocusRef.current;
        if (target?.isConnected && typeof target.focus === "function") {
          target.focus();
        }
      }
    };
    // Focus should be managed once when the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const closeFromOutside = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        restoreFocusRef.current = false;
        onClose(false);
      }
    };

    // Scoped container keyboard listener handles Arrow navigation & Home/End
    // Escape is coordinated centrally by App.tsx without competing capture listeners
    const onMenuKeyDown = (event: KeyboardEvent) => {
      if (!menuRef.current?.contains(document.activeElement)) return;

      if (event.key === "Tab") {
        // Let the browser move focus out, dismiss menu without restoring focus
        restoreFocusRef.current = false;
        onClose(false);
        return;
      }

      const enabled = getEnabledIndices(items);
      if (enabled.length === 0) return;

      const activeIndex = itemRefs.current.findIndex(
        (node) => node === document.activeElement,
      );
      const enabledPosition = enabled.indexOf(activeIndex);

      const moveFocus = (nextEnabledPosition: number) => {
        event.preventDefault();
        const index = enabled[nextEnabledPosition];
        itemRefs.current[index]?.focus();
      };

      if (event.key === "ArrowDown") {
        const next =
          enabledPosition < 0 ? 0 : (enabledPosition + 1) % enabled.length;
        moveFocus(next);
      } else if (event.key === "ArrowUp") {
        const next =
          enabledPosition < 0
            ? enabled.length - 1
            : (enabledPosition - 1 + enabled.length) % enabled.length;
        moveFocus(next);
      } else if (event.key === "Home") {
        moveFocus(0);
      } else if (event.key === "End") {
        moveFocus(enabled.length - 1);
      }
    };

    const closeOnViewportChange = () => {
      restoreFocusRef.current = false;
      onClose(false);
    };

    document.addEventListener("pointerdown", closeFromOutside, true);
    window.addEventListener("keydown", onMenuKeyDown);
    window.addEventListener("resize", closeOnViewportChange);
    window.addEventListener("wheel", closeOnViewportChange, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", closeFromOutside, true);
      window.removeEventListener("keydown", onMenuKeyDown);
      window.removeEventListener("resize", closeOnViewportChange);
      window.removeEventListener("wheel", closeOnViewportChange);
    };
  }, [items, onClose]);

  if (typeof document === "undefined") return null;

  const menu = (
    <div
      ref={menuRef}
      role="menu"
      data-testid="canvas-context-menu"
      aria-label="Schematic Context Menu"
      aria-orientation="vertical"
      tabIndex={-1}
      className="fixed z-[100] min-w-[196px] py-1.5 border rounded-lg shadow-xl select-none cb-focus-ring"
      style={{
        left: position.x,
        top: position.y,
        visibility: measured ? "visible" : "hidden",
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        boxShadow: "var(--shadow-panel)",
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          restoreFocusRef.current = true;
          onClose(true);
        }
      }}
    >
      {items.map((item, index) => (
        <button
          key={item.id}
          ref={(node) => {
            itemRefs.current[index] = node;
          }}
          type="button"
          role="menuitem"
          tabIndex={-1}
          disabled={item.disabled}
          aria-disabled={item.disabled || undefined}
          onClick={() => {
            if (item.disabled) return;
            restoreFocusRef.current = false;
            item.onSelect();
            onClose();
          }}
          className={`group w-full px-3 py-1.5 flex items-center justify-between gap-6 text-left text-[12px] transition-colors disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--hover-bg)] focus-visible:bg-[var(--hover-bg)] focus-visible:outline-none hover:text-[var(--hover-text)] focus-visible:text-[var(--hover-text)] ${item.danger
            ? "text-[var(--status-danger)]"
            : "text-[var(--text-primary)]"
            }`}
        >
          <span>{item.label}</span>
          {item.shortcut && (
            <span className="text-[10.5px] font-mono text-[var(--text-muted)] group-hover:text-[var(--hover-muted-text)] group-focus-visible:text-[var(--hover-muted-text)]">
              {item.shortcut}
            </span>
          )}
        </button>
      ))}
    </div>
  );

  return createPortal(menu, document.body);
};
