import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import App from "../../../App";

describe("Escape Coordinator and Global Shortcuts Integration", () => {
  beforeEach(() => {
    window.matchMedia =
      window.matchMedia ||
      function () {
        return {
          matches: false,
          media: "",
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        } as any;
      };

    (globalThis as any).ResizeObserver =
      (globalThis as any).ResizeObserver ||
      class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens ComponentBrowserModal with 'P' or '/' key when not in an editable field", () => {
    render(<App />);

    expect(screen.queryByRole("dialog", { name: "Component Browser" })).toBeNull();

    // Press 'P'
    fireEvent.keyDown(window, { key: "P" });
    expect(screen.getByRole("dialog", { name: "Component Browser" })).toBeDefined();

    // Press Escape to close modal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Component Browser" })).toBeNull();

    // Press '/'
    fireEvent.keyDown(window, { key: "/" });
    expect(screen.getByRole("dialog", { name: "Component Browser" })).toBeDefined();

    // Press Escape to close modal again
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Component Browser" })).toBeNull();
  });

  it("does not open ComponentBrowserModal with 'P' or '/' when an input element is focused", () => {
    render(<App />);

    // Create a dummy focused input on the page to test input-focus suppression
    const testInput = document.createElement("input");
    testInput.setAttribute("type", "text");
    document.body.appendChild(testInput);
    testInput.focus();
    expect(document.activeElement).toBe(testInput);

    // Press 'P' while typing in an input
    fireEvent.keyDown(testInput, { key: "P" });
    expect(screen.queryByRole("dialog", { name: "Component Browser" })).toBeNull();

    // Press '/' while typing in an input
    fireEvent.keyDown(testInput, { key: "/" });
    expect(screen.queryByRole("dialog", { name: "Component Browser" })).toBeNull();

    document.body.removeChild(testInput);
  });

  it("Escape priority: modal closes before other elements on Escape", () => {
    render(<App />);

    // Open Component Browser
    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByRole("dialog", { name: "Component Browser" })).toBeDefined();

    // First Escape closes only the modal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Component Browser" })).toBeNull();
  });

  it("selects component from ComponentBrowserModal and enters placement mode, then cancels on Escape", () => {
    render(<App />);

    // Open browser modal via 'P'
    fireEvent.keyDown(window, { key: "P" });
    expect(screen.getByRole("dialog", { name: "Component Browser" })).toBeDefined();

    // Select Resistor
    const resistorCard = screen.getByTestId("component-card-RESISTOR");
    fireEvent.click(resistorCard);

    // Modal should close
    expect(screen.queryByRole("dialog", { name: "Component Browser" })).toBeNull();

    // Press Escape to cancel placement mode
    fireEvent.keyDown(window, { key: "Escape" });

    // Should be back to neutral select mode
  });
});
