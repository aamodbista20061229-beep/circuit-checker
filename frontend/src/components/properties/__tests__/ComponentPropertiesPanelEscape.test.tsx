import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ComponentPropertiesPanel } from "../ComponentPropertiesPanel";
import { COMPONENT_CATALOG } from "../../../data/componentCatalog";

describe("ComponentPropertiesPanel - Escape and Focus Retainer", () => {
  const resistorItem = COMPONENT_CATALOG.find((c) => c.type === "RESISTOR")!;

  it("applies viewport-bounding CSS constraints", () => {
    const { container } = render(
      <ComponentPropertiesPanel
        component={resistorItem}
        currentParams={{ value: 1000, unit: "Ω" }}
        onUpdateParams={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const panel = container.querySelector("[role='region'][aria-label='Component Properties']");
    expect(panel).not.toBeNull();
    const className = panel?.className || "";
    expect(className).toContain("max-w-[calc(100% - 2rem)]");
    expect(className).toContain("max-h-[min(380px,calc(100% - 2rem))]");
    expect(className).toContain("overflow-y-auto");
  });

  it("retains focus on panel on first Escape when input is focused, and closes on second Escape", () => {
    const onClose = vi.fn();
    const { container } = render(
      <ComponentPropertiesPanel
        component={resistorItem}
        currentParams={{ value: 1000, unit: "Ω" }}
        onUpdateParams={vi.fn()}
        onClose={onClose}
      />
    );

    const panel = container.querySelector("[role='region'][aria-label='Component Properties']") as HTMLElement;
    expect(panel).not.toBeNull();

    // Find the primary value input
    const inputs = screen.getAllByRole("spinbutton");
    const valueInput = inputs[0];
    expect(valueInput).toBeDefined();

    // Focus the input
    valueInput.focus();
    expect(document.activeElement).toBe(valueInput);

    // Press Escape while input is focused
    fireEvent.keyDown(valueInput, {
      key: "Escape",
    });

    // First Escape: input is blurred, focus moves to panel container, onClose is NOT called
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(panel);

    // Second Escape: panel container is focused, pressing Escape now calls onClose
    fireEvent.keyDown(panel, {
      key: "Escape",
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes immediately on first Escape if no input is focused", () => {
    const onClose = vi.fn();
    const { container } = render(
      <ComponentPropertiesPanel
        component={resistorItem}
        currentParams={{ value: 1000, unit: "Ω" }}
        onUpdateParams={vi.fn()}
        onClose={onClose}
      />
    );

    const panel = container.querySelector("[role='region'][aria-label='Component Properties']") as HTMLElement;
    panel.focus();

    fireEvent.keyDown(panel, {
      key: "Escape",
      target: panel,
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
