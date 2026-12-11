import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ComponentBrowserModal } from "../ComponentBrowserModal";
import { COMPONENT_CATALOG } from "../../../data/componentCatalog";

describe("ComponentBrowserModal", () => {
  let rootContainer: HTMLDivElement;

  beforeEach(() => {
    // Setup a mock #root element for inert/aria-hidden testing
    rootContainer = document.createElement("div");
    rootContainer.id = "root";
    document.body.appendChild(rootContainer);
  });

  afterEach(() => {
    if (rootContainer.parentNode) {
      rootContainer.parentNode.removeChild(rootContainer);
    }
    vi.restoreAllMocks();
  });

  it("does not render when isOpen is false", () => {
    render(
      <ComponentBrowserModal
        isOpen={false}
        onClose={vi.fn()}
        onSelectComponent={vi.fn()}
      />
    );

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders dialog with all 8 V1 canonical components by default when isOpen is true", () => {
    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={vi.fn()}
        onSelectComponent={vi.fn()}
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeDefined();
    expect(dialog.getAttribute("aria-label")).toBe("Component Browser");

    // All 9 components should be present (including SPST switch)
    expect(COMPONENT_CATALOG.length).toBe(9);
    for (const item of COMPONENT_CATALOG) {
      expect(screen.getByTestId(`component-card-${item.id}`)).toBeDefined();
      expect(screen.getByText(item.name)).toBeDefined();
    }
  });

  it("filters components by category pills", () => {
    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={vi.fn()}
        onSelectComponent={vi.fn()}
      />
    );

    // Click Passives category
    const passivesBtn = screen.getByTestId("category-chip-passives");
    fireEvent.click(passivesBtn);

    // Passives should show R, L, C (3 components)
    expect(screen.getByTestId("component-card-RESISTOR")).toBeDefined();
    expect(screen.getByTestId("component-card-INDUCTOR")).toBeDefined();
    expect(screen.getByTestId("component-card-CAPACITOR")).toBeDefined();
    expect(screen.queryByTestId("component-card-DC_VOLTAGE_SOURCE")).toBeNull();
    expect(screen.queryByTestId("component-card-GROUND")).toBeNull();

    // Click Sources category
    const sourcesBtn = screen.getByTestId("category-chip-sources");
    fireEvent.click(sourcesBtn);

    // Sources should show V_DC, V_AC, I_DC, I_AC (4 components)
    expect(screen.getByTestId("component-card-DC_VOLTAGE_SOURCE")).toBeDefined();
    expect(screen.getByTestId("component-card-AC_VOLTAGE_SOURCE")).toBeDefined();
    expect(screen.getByTestId("component-card-DC_CURRENT_SOURCE")).toBeDefined();
    expect(screen.getByTestId("component-card-AC_CURRENT_SOURCE")).toBeDefined();
    expect(screen.queryByTestId("component-card-RESISTOR")).toBeNull();

    // Click Connections category
    const connBtn = screen.getByTestId("category-chip-connections");
    fireEvent.click(connBtn);

    // Connections should show GND (1 component)
    expect(screen.getByTestId("component-card-GROUND")).toBeDefined();
    expect(screen.queryByTestId("component-card-RESISTOR")).toBeNull();

    // Return to All
    const allBtn = screen.getByTestId("category-chip-all");
    fireEvent.click(allBtn);
    expect(screen.getAllByRole("option").length).toBe(9);
  });

  it("filters components by search query (prefix, type, keyword, name)", () => {
    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={vi.fn()}
        onSelectComponent={vi.fn()}
      />
    );

    const searchInput = screen.getByTestId("component-browser-search-input");

    // Search by prefix 'res'
    fireEvent.change(searchInput, { target: { value: "res" } });
    expect(screen.getByTestId("component-card-RESISTOR")).toBeDefined();
    expect(screen.queryByTestId("component-card-CAPACITOR")).toBeNull();

    // Search by keyword 'ohm'
    fireEvent.change(searchInput, { target: { value: "ohm" } });
    expect(screen.getByTestId("component-card-RESISTOR")).toBeDefined();
    expect(screen.queryByTestId("component-card-CAPACITOR")).toBeNull();

    // Search by type 'AC_VOLTAGE_SOURCE'
    fireEvent.change(searchInput, { target: { value: "vac" } });
    expect(screen.getByTestId("component-card-AC_VOLTAGE_SOURCE")).toBeDefined();
    expect(screen.queryByTestId("component-card-RESISTOR")).toBeNull();

    // Search by 'ground'
    fireEvent.change(searchInput, { target: { value: "ground" } });
    expect(screen.getByTestId("component-card-GROUND")).toBeDefined();
  });

  it("shows empty state message when search query has no matches and clears search", () => {
    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={vi.fn()}
        onSelectComponent={vi.fn()}
      />
    );

    const searchInput = screen.getByTestId("component-browser-search-input");
    fireEvent.change(searchInput, { target: { value: "opamp" } });

    expect(screen.getByText(/No components match/i)).toBeDefined();

    // Click Clear Search button
    const clearBtn = screen.getByRole("button", { name: /Clear search/i });
    fireEvent.click(clearBtn);

    expect(screen.getAllByRole("option").length).toBe(9);
  });

  it("selects component on card click, invoking onSelectComponent and onClose", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={onClose}
        onSelectComponent={onSelect}
      />
    );

    const resistorCard = screen.getByTestId("component-card-RESISTOR");
    fireEvent.click(resistorCard);

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "RESISTOR",
        type: "RESISTOR",
      })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("navigates list with ArrowDown, ArrowUp, and selects with Enter", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={onClose}
        onSelectComponent={onSelect}
      />
    );

    const searchInput = screen.getByTestId("component-browser-search-input");

    // Initially index 0 (Resistor) is highlighted
    // Press ArrowDown once to select index 1: Inductor (L)
    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    // Press Enter to place
    fireEvent.keyDown(searchInput, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "INDUCTOR",
        type: "INDUCTOR",
      })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("navigates with number keys 1-7 and 0 when list or card is focused", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={onClose}
        onSelectComponent={onSelect}
      />
    );

    const list = screen.getByRole("listbox");

    // Press '3' when list is focused -> Inductor (shortcut '3')
    fireEvent.keyDown(list, { key: "3" });

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "INDUCTOR",
        type: "INDUCTOR",
      })
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    // Press '0' -> Ground (shortcut '0')
    fireEvent.keyDown(list, { key: "0" });
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "GROUND",
        type: "GROUND",
      })
    );
  });

  it("allows typing digits into search input without triggering quick placement shortcuts", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={onClose}
        onSelectComponent={onSelect}
      />
    );

    const searchInput = screen.getByTestId("component-browser-search-input");

    // Press '1' inside search input
    fireEvent.keyDown(searchInput, { key: "1" });

    // onSelect should NOT be called; digits in search input belong to text search
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("applies inert and aria-hidden to #root when open, and restores on unmount", () => {
    expect(rootContainer.hasAttribute("inert")).toBe(false);
    expect(rootContainer.hasAttribute("aria-hidden")).toBe(false);

    const { unmount } = render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={vi.fn()}
        onSelectComponent={vi.fn()}
      />
    );

    expect(rootContainer.hasAttribute("inert")).toBe(true);
    expect(rootContainer.getAttribute("aria-hidden")).toBe("true");

    unmount();

    expect(rootContainer.hasAttribute("inert")).toBe(false);
    expect(rootContainer.hasAttribute("aria-hidden")).toBe(false);
  });

  it("indicates currently active placement item with active styling and badge", () => {
    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={vi.fn()}
        onSelectComponent={vi.fn()}
        activePlacementItemId="RESISTOR"
      />
    );

    const resistorCard = screen.getByTestId("component-card-RESISTOR");
    expect(resistorCard.className).toContain("selected");
    expect(resistorCard.textContent).toContain("Active");
  });

  it("traps Tab key focus inside the modal dialog", () => {
    render(
      <ComponentBrowserModal
        isOpen={true}
        onClose={vi.fn()}
        onSelectComponent={vi.fn()}
      />
    );

    const dialog = screen.getByRole("dialog");
    const closeBtn = screen.getByTestId("component-browser-close-btn");
    const list = screen.getByRole("listbox");

    // Focus close button (first focusable element) and press Shift+Tab
    closeBtn.focus();
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    // Focus should wrap around to last element (listbox)
    expect(document.activeElement).toBe(list);

    // Press Tab from last element
    fireEvent.keyDown(dialog, { key: "Tab" });
    // Focus should wrap around to first element (closeBtn)
    expect(document.activeElement).toBe(closeBtn);
  });
});
