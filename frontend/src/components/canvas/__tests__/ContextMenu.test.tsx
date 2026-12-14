import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  buildCanvasMenuItems,
  buildComponentMenuItems,
  buildJunctionMenuItems,
  buildWireMenuItems,
  ContextMenu,
  type ContextMenuItem,
} from "../ContextMenu";

const noop = () => undefined;

describe("context menu item builders", () => {
  it("builds the component actions in the approved order", () => {
    const items = buildComponentMenuItems({
      onEditParameters: noop,
      onRotateCW: noop,
      onRotateCCW: noop,
      onDelete: noop,
    });

    expect(items.map((item) => item.label)).toEqual([
      "Edit Parameter",
      "Rotate CW",
      "Rotate CCW",
      "Delete",
    ]);
    expect(items.map((item) => item.shortcut)).toEqual([
      "E",
      "R",
      "Shift+R",
      "Del",
    ]);
    expect(items[3].danger).toBe(true);
  });

  it("builds wire and junction actions", () => {
    const wireItems = buildWireMenuItems({
      onInsertJunction: noop,
      onDelete: noop,
    });
    const junctionItems = buildJunctionMenuItems({ onDelete: noop });

    expect(wireItems.map((item) => item.label)).toEqual([
      "Insert Junction",
      "Delete Wire",
    ]);
    expect(junctionItems.map((item) => item.label)).toEqual([
      "Delete Junction",
    ]);
  });

  it("builds measurement items for components, wires, and junctions with checked states", () => {
    const onToggleVoltage = vi.fn();
    const onToggleCurrent = vi.fn();
    const onTogglePower = vi.fn();
    const onShowAll = vi.fn();
    const onHideAll = vi.fn();

    const compItems = buildComponentMenuItems({
      onEditParameters: noop,
      onRotateCW: noop,
      onRotateCCW: noop,
      onDelete: noop,
      measurements: {
        voltageChecked: true,
        currentChecked: false,
        powerChecked: true,
        onToggleVoltage,
        onToggleCurrent,
        onTogglePower,
        onShowAll,
        onHideAll,
      },
    });

    expect(compItems.some((i) => i.label === "Voltage Across Component" && i.checked === true)).toBe(true);
    expect(compItems.some((i) => i.label === "Component Current" && i.checked === false)).toBe(true);
    expect(compItems.some((i) => i.label === "Component Power" && i.checked === true)).toBe(true);
    expect(compItems.some((i) => i.label === "Show All Measurements")).toBe(true);
    expect(compItems.some((i) => i.label === "Hide All Measurements")).toBe(true);

    const wireItems = buildWireMenuItems({
      onInsertJunction: noop,
      onDelete: noop,
      measurements: {
        currentChecked: true,
        currentDisabled: true,
        currentDisabledReason: "Wire in loop",
        voltageChecked: false,
        nodeNameChecked: true,
      },
    });

    const wireCurrent = wireItems.find((i) => i.label === "Wire Current");
    expect(wireCurrent?.checked).toBe(true);
    expect(wireCurrent?.disabled).toBe(true);
    expect(wireCurrent?.tooltip).toBe("Wire in loop");

    const onRenameNode = vi.fn();
    const juncItems = buildJunctionMenuItems({
      onDelete: noop,
      measurements: {
        voltageChecked: true,
        nodeNameChecked: false,
        onRenameNode,
      },
    });

    expect(juncItems.some((i) => i.label === "Node Voltage" && i.checked === true)).toBe(true);
    expect(juncItems.some((i) => i.label === "Rename Node...")).toBe(true);
  });

  it("disables unavailable canvas history actions and includes Select All when provided", () => {
    const onSelectAll = vi.fn();
    const items = buildCanvasMenuItems({
      canUndo: false,
      canRedo: true,
      onUndo: noop,
      onRedo: noop,
      onFitView: noop,
      onSelectAll,
    });

    expect(items.map((item) => item.label)).toEqual([
      "Select All",
      "Undo",
      "Redo",
      "Fit View",
    ]);
    expect(items[0].disabled).toBeFalsy();
    expect(items[1].disabled).toBe(true);
    expect(items[2].disabled).toBe(false);
    expect(items[3].disabled).toBeFalsy();

    items[0].onSelect();
    expect(onSelectAll).toHaveBeenCalledTimes(1);
  });
});

describe("ContextMenu", () => {
  const renderMenu = (
    items: ContextMenuItem[],
    position: { x: number; y: number } = { x: 20, y: 20 },
  ) => {
    const onClose = vi.fn();
    const view = render(
      <ContextMenu x={position.x} y={position.y} items={items} onClose={onClose} />,
    );
    return { ...view, onClose };
  };

  it("focuses the first enabled action when it opens", () => {
    const onSelect = vi.fn();
    renderMenu([
      { id: "a", label: "Alpha", onSelect },
      { id: "b", label: "Beta", disabled: true, onSelect: noop },
    ]);

    expect(screen.getByRole("menu")).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: /Alpha/ }),
    );
  });

  it("runs the selected action and closes the menu", () => {
    const onSelect = vi.fn();
    const { onClose } = renderMenu([
      { id: "a", label: "Alpha", onSelect },
    ]);

    fireEvent.click(screen.getByRole("menuitem", { name: /Alpha/ }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not run disabled actions", () => {
    const onSelect = vi.fn();
    renderMenu([{ id: "a", label: "Alpha", disabled: true, onSelect }]);

    fireEvent.click(screen.getByRole("menuitem", { name: /Alpha/ }));

    expect(onSelect).not.toHaveBeenCalled();
  });

  it("cycles focus with arrow keys, skipping disabled actions", () => {
    renderMenu([
      { id: "a", label: "Alpha", onSelect: noop },
      { id: "b", label: "Beta", disabled: true, onSelect: noop },
      { id: "c", label: "Gamma", onSelect: noop },
    ]);
    const alpha = screen.getByRole("menuitem", { name: /Alpha/ });
    const gamma = screen.getByRole("menuitem", { name: /Gamma/ });

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(document.activeElement).toBe(gamma);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(document.activeElement).toBe(alpha);

    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(document.activeElement).toBe(gamma);

    fireEvent.keyDown(window, { key: "Home" });
    expect(document.activeElement).toBe(alpha);

    fireEvent.keyDown(window, { key: "End" });
    expect(document.activeElement).toBe(gamma);
  });

  it("closes on Escape", () => {
    const { onClose } = renderMenu([
      { id: "a", label: "Alpha", onSelect: noop },
    ]);

    fireEvent.keyDown(document.activeElement ?? window, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes when the user presses Tab", () => {
    const { onClose } = renderMenu([
      { id: "a", label: "Alpha", onSelect: noop },
    ]);

    fireEvent.keyDown(window, { key: "Tab" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on an outside pointer press", () => {
    const { onClose } = renderMenu([
      { id: "a", label: "Alpha", onSelect: noop },
    ]);

    fireEvent.pointerDown(document.body);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stays open when the pointer presses inside the menu", () => {
    const { onClose } = renderMenu([
      { id: "a", label: "Alpha", onSelect: noop },
    ]);

    fireEvent.pointerDown(screen.getByRole("menuitem", { name: /Alpha/ }));

    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps an overflowing menu inside the viewport", () => {
    renderMenu(
      [{ id: "a", label: "Alpha", onSelect: noop }],
      { x: 10_000, y: 10_000 },
    );

    // jsdom reports zero-sized elements, so the clamp uses the viewport with
    // only the configured margin applied.
    expect(screen.getByRole("menu").style.left).toBe(
      `${window.innerWidth - 8}px`,
    );
    expect(screen.getByRole("menu").style.top).toBe(
      `${window.innerHeight - 8}px`,
    );
  });

  it("renders checked checkmark indicator for checked menu items", () => {
    renderMenu([
      { id: "a", label: "Measurement Option", checked: true, onSelect: noop },
      { id: "b", label: "Unchecked Option", checked: false, onSelect: noop },
    ]);

    expect(screen.getByRole("menuitemcheckbox", { name: /Measurement Option/ })).toBeTruthy();
    expect(screen.getByTestId("menuitem-check-indicator-a")).toBeTruthy();
    expect(screen.queryByTestId("menuitem-check-indicator-b")).toBeNull();
  });
});
