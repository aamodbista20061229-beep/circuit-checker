import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CircuitComponent } from "../../types/circuit";
import { ComponentCategory, ComponentCatalogItem, ComponentParameters } from "../../types/workspace";
import { COMPONENT_CATALOG } from "../../data/componentCatalog";
import { componentToDisplayParams } from "../../utils/circuitAdapter";
import { SchematicSymbol } from "../symbols/SchematicSymbols";
import { Tooltip } from "../ui/Tooltip";

interface ComponentLibraryProps {
  selectedComponent?: ComponentCatalogItem | null;
  activePlacementItem?: ComponentCatalogItem | null;
  paramsMap?: Record<string, ComponentParameters>;
  placedComponents?: CircuitComponent[];
  selectedComponentId?: string | null;
  onSelectComponent: (component: ComponentCatalogItem | null) => void;
  onSelectPlacedComponent?: (id: string) => void;
}

const COMPONENT_TYPE_LABELS: Record<string, string> = {
  resistor: "Resistor",
  capacitor: "Capacitor",
  inductor: "Inductor",
  dc_voltage_source: "DC Voltage Source",
  ac_voltage_source: "AC Voltage Source",
  dc_current_source: "DC Current Source",
  ac_current_source: "AC Current Source",
  ground: "Ground",
};

function formatComponentType(type: string): string {
  return COMPONENT_TYPE_LABELS[type] ?? type;
}

function formatComponentValue(comp: CircuitComponent): string {
  if (comp.type === "ground") return "0 V (Ref)";
  const p = componentToDisplayParams(comp);
  if (comp.type === "ac_voltage_source" || comp.type === "ac_current_source") {
    const ph = p.phase !== undefined ? p.phase : 0;
    return `${p.value} ${p.unit} ∠ ${ph}°`;
  }
  return `${p.value} ${p.unit}`;
}

const COMPONENT_SHORTCUTS: Record<string, string> = {
  RESISTOR: "1",
  CAPACITOR: "2",
  INDUCTOR: "3",
  DC_VOLTAGE_SOURCE: "4",
  AC_VOLTAGE_SOURCE: "5",
  DC_CURRENT_SOURCE: "6",
  AC_CURRENT_SOURCE: "7",
  GROUND: "0",
};

export const ComponentLibrary: React.FC<ComponentLibraryProps> = ({
  selectedComponent,
  activePlacementItem,
  paramsMap = {},
  placedComponents = [],
  selectedComponentId,
  onSelectComponent,
  onSelectPlacedComponent,
}) => {
  const [activeTab, setActiveTab] = useState<"components" | "workspace">("components");
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<ComponentCategory | "All">("All");
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isDraggingRef = useRef(false);

  // Keyboard shortcut '/' to open & focus search, and 'Escape' to clear search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";

      if (e.key === "/" && !isInputFocused) {
        e.preventDefault();
        setIsCollapsed(false);
        setActiveTab("components");
        setTimeout(() => searchInputRef.current?.focus(), 40);
      } else if (e.key === "Escape" && document.activeElement === searchInputRef.current) {
        setSearchQuery("");
        searchInputRef.current?.blur();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const getDisplayValue = (item: ComponentCatalogItem) => {
    const custom = paramsMap[item.id];
    if (!custom) return item.defaultValueDisplay;
    if (item.type === "GROUND") return "0 V (Ref)";
    if (item.type === "AC_VOLTAGE_SOURCE" || item.type === "AC_CURRENT_SOURCE") {
      const ph = custom.phase !== undefined ? custom.phase : 0;
      return `${custom.value} ${custom.unit} ∠ ${ph}°`;
    }
    return `${custom.value} ${custom.unit}`;
  };

  const getShortCategoryLabel = (cat: ComponentCategory) => {
    if (cat === "Basic Components") return "Basic";
    if (cat === "Connections") return "Connection";
    return "Source";
  };

  const filteredComponents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return COMPONENT_CATALOG.filter((item) => {
      const matchesCategory =
        activeCategory === "All" || item.category === activeCategory;
      if (!matchesCategory) return false;
      if (!query) return true;

      const val = getDisplayValue(item).toLowerCase();
      return (
        item.name.toLowerCase().includes(query) ||
        item.prefix.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query) ||
        val.includes(query) ||
        item.defaultValueDisplay.toLowerCase().includes(query) ||
        item.keywords.some((k) => k.includes(query))
      );
    });
  }, [searchQuery, activeCategory, paramsMap]);

  const groupedCategories: ComponentCategory[] = [
    "Basic Components",
    "Sources",
    "Connections",
  ];

  const toggleCategoryCollapse = (category: string) => {
    setCollapsedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  };

  if (isCollapsed) {
    return (
      <div className="absolute top-4 left-4 z-20">
        <Tooltip content="Expand Component Palette" shortcut="/" position="right">
          <button
            type="button"
            onClick={() => setIsCollapsed(false)}
            className="h-9 px-3 rounded-[var(--radius-card)] border flex items-center gap-2 text-[12px] font-medium select-none cb-interactive-surface"
            style={{
              boxShadow: "var(--shadow-panel)",
            }}
            aria-label="Expand Component Palette"
          >
            <svg
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--accent-primary)" }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
            </svg>
            <span>Palette</span>
            <kbd
              className="px-1.5 py-0.5 rounded text-[10px] font-mono border leading-none"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-strong)",
                color: "var(--text-muted)",
              }}
            >
              /
            </kbd>
          </button>
        </Tooltip>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Component Palette & Workspace Browser"
      className="absolute top-4 left-4 z-20 w-[276px] md:w-[304px] max-w-[calc(100vw-2rem)] max-sm:max-h-[calc(46vh)] max-h-[calc(100vh-156px)] cb-panel flex flex-col select-none overflow-hidden"
    >
      {/* Palette Header: Dual Tabs (Components | Workspace) + Collapse */}
      <div
        className="h-[44px] px-3 flex items-center justify-between border-b shrink-0 gap-2"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div
          role="tablist"
          aria-label="Palette Mode"
          className="flex items-center p-0.5 border"
          style={{
            borderRadius: "var(--radius-card)",
            backgroundColor: "var(--bg-inset)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "components"}
            onClick={() => setActiveTab("components")}
            className={`px-2.5 py-1 rounded-[var(--radius-control)] text-[11.5px] cb-focus-ring cursor-pointer ${
              activeTab === "components"
                ? "font-semibold"
                : "cb-ghost-btn font-medium"
            }`}
            style={
              activeTab === "components"
                ? {
                    backgroundColor: "var(--bg-elevated)",
                    color: "var(--text-primary)",
                    boxShadow: "inset 0 0 0 1px var(--border-strong)",
                  }
                : undefined
            }
          >
            Components
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "workspace"}
            onClick={() => setActiveTab("workspace")}
            className={`px-2.5 py-1 rounded-[var(--radius-control)] text-[11.5px] cb-focus-ring cursor-pointer flex items-center gap-1.5 ${
              activeTab === "workspace"
                ? "font-semibold"
                : "cb-ghost-btn font-medium"
            }`}
            style={
              activeTab === "workspace"
                ? {
                    backgroundColor: "var(--bg-elevated)",
                    color: "var(--text-primary)",
                    boxShadow: "inset 0 0 0 1px var(--border-strong)",
                  }
                : undefined
            }
          >
            <span>Workspace</span>
            {placedComponents.length > 0 && (
              <span
                data-testid="workspace-count-badge"
                className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold"
                style={{
                  backgroundColor: activeTab === "workspace" ? "var(--accent-muted)" : "var(--bg-inset)",
                  color: activeTab === "workspace" ? "var(--accent-primary)" : "var(--text-muted)",
                }}
              >
                {placedComponents.length}
              </span>
            )}
          </button>
        </div>

        <Tooltip content="Collapse Palette" position="bottom">
          <button
            type="button"
            onClick={() => setIsCollapsed(true)}
            className="w-7 h-7 flex items-center justify-center rounded-[var(--radius-control)] cb-ghost-btn"
            aria-label="Collapse Palette"
          >
            <svg
              className="w-3.5 h-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
        </Tooltip>
      </div>

      {/* Palette Body */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {activeTab === "components" ? (
          <>
            {/* Search & Category Filter Controls */}
            <div
              className="px-3 py-2.5 border-b shrink-0 space-y-2"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <div
                className="relative flex items-center rounded-[var(--radius-control)] border px-2.5 py-1.5 transition-colors focus-within:border-[var(--accent-primary)] focus-within:ring-1 focus-within:ring-[var(--accent-primary)]"
                style={{
                  backgroundColor: "var(--bg-inset)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <svg
                  className="w-3.5 h-3.5 mr-2 shrink-0"
                  style={{ color: "var(--text-muted)" }}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search components..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-transparent border-none outline-none text-[12px] placeholder:text-[var(--text-muted)]"
                  style={{ color: "var(--text-primary)" }}
                  aria-label="Search component catalogue"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="p-0.5 rounded-[var(--radius-control)] cb-ghost-btn"
                    aria-label="Clear Search"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                ) : (
                  <kbd
                    className="px-1.5 py-0.5 rounded text-[10px] font-mono border leading-none shrink-0"
                    style={{
                      backgroundColor: "var(--bg-elevated)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-muted)",
                    }}
                  >
                    /
                  </kbd>
                )}
              </div>

              {/* Category Filter Pills */}
              <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
                {(["All", "Basic Components", "Sources", "Connections"] as const).map((cat) => {
                  const isCatActive = activeCategory === cat;
                  const label =
                    cat === "Basic Components"
                      ? "Basic"
                      : cat === "Connections"
                      ? "Ground"
                      : cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      aria-pressed={isCatActive}
                      className={`px-2 py-0.5 text-[11px] rounded-[var(--radius-control)] border whitespace-nowrap cb-focus-ring cursor-pointer ${
                        isCatActive
                          ? "font-semibold"
                          : "border-transparent cb-ghost-btn font-medium"
                      }`}
                      style={
                        isCatActive
                          ? {
                              backgroundColor: "var(--accent-muted)",
                              borderColor: "var(--accent-primary)",
                              color: "var(--accent-primary)",
                            }
                          : undefined
                      }
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Indexed Component Catalogue */}
            <div className="flex-1 overflow-y-auto py-1.5">
              {filteredComponents.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs" style={{ color: "var(--text-muted)" }}>
                  <p className="font-medium" style={{ color: "var(--text-secondary)" }}>
                    No matching components
                  </p>
                  <p className="text-[11px] mt-1">
                    Adjust your search term or category filter
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setActiveCategory("All");
                    }}
                    className="mt-3 px-2.5 py-1 rounded-[var(--radius-control)] text-[11px] font-medium border cb-interactive"
                  >
                    Reset Filter
                  </button>
                </div>
              ) : (
                <div className="space-y-1">
                  {groupedCategories.map((category) => {
                    const categoryItems = filteredComponents.filter(
                      (item) => item.category === category
                    );
                    if (categoryItems.length === 0) return null;
                    const isCatCollapsed = collapsedCategories[category];

                    return (
                      <section key={category} aria-label={category}>
                        {/* Category Section Header */}
                        <button
                          type="button"
                          onClick={() => toggleCategoryCollapse(category)}
                          className="w-full flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.06em] py-1.5 px-3 cb-ghost-btn group"
                          aria-expanded={!isCatCollapsed}
                        >
                          <span className="flex items-center gap-1.5">
                            <span>{category}</span>
                            <span className="text-[10px] font-mono opacity-65">
                              {categoryItems.length}
                            </span>
                          </span>
                          <svg
                            className={`w-3 h-3 opacity-70 transition-transform duration-150 ${
                              isCatCollapsed ? "-rotate-90" : ""
                            }`}
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                          >
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>

                        {/* Clean Indexed Rows with Hairline Separators */}
                        {!isCatCollapsed && (
                          <div
                            className="border-t border-b divide-y"
                            style={{
                              borderColor: "var(--border-subtle)",
                            }}
                          >
                            {categoryItems.map((item) => {
                              const isPlacementActive =
                                activePlacementItem?.id === item.id ||
                                selectedComponent?.id === item.id;
                              const displayVal = getDisplayValue(item);
                              const shortCat = getShortCategoryLabel(item.category);
                              const shortcutKey = COMPONENT_SHORTCUTS[item.type];

                              return (
                                <button
                                  key={item.id}
                                  data-testid={`catalog-item-${item.type}`}
                                  type="button"
                                  draggable
                                  onDragStart={(e) => {
                                    isDraggingRef.current = true;
                                    e.dataTransfer.setData("application/circuit-component", item.type);
                                    e.dataTransfer.effectAllowed = "copy";
                                  }}
                                  onDragEnd={() => {
                                    setTimeout(() => {
                                      isDraggingRef.current = false;
                                    }, 80);
                                  }}
                                  onClick={() => {
                                    if (isDraggingRef.current) return;
                                    onSelectComponent(isPlacementActive ? null : item);
                                  }}
                                  aria-pressed={isPlacementActive}
                                  style={{ borderColor: "var(--border-subtle)" }}
                                  className={`group relative w-full text-left px-3 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer cb-focus-ring ${
                                    isPlacementActive
                                      ? "bg-[var(--selected-bg)] text-[var(--selected-text)]"
                                      : "bg-transparent text-[var(--text-primary)] hover:bg-[var(--hover-bg)] hover:text-[var(--hover-text)] active:bg-[var(--active-bg)]"
                                  }`}
                                >
                                  {/* Selected Left Accent Bar */}
                                  {isPlacementActive && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute left-0 top-0 bottom-0 w-[3px]"
                                      style={{ backgroundColor: "var(--selected-border)" }}
                                    />
                                  )}

                                  {/* Prominent Unboxed Schematic Symbol Preview */}
                                  <div
                                    className={`w-10 h-7 flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                                      isPlacementActive
                                        ? "text-[var(--selected-accent)]"
                                        : "text-[var(--text-secondary)] group-hover:text-[var(--hover-text)]"
                                    }`}
                                  >
                                    <SchematicSymbol type={item.type} className="w-10 h-6" />
                                  </div>

                                  {/* Indexed Component Specification & Metadata */}
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-1.5">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span
                                          className={`text-[12px] font-semibold truncate ${
                                            isPlacementActive
                                              ? "text-[var(--selected-text)]"
                                              : "text-[var(--text-primary)] group-hover:text-[var(--hover-text)]"
                                          }`}
                                        >
                                          {item.name}
                                        </span>
                                        <span
                                          className={`text-[10px] font-mono px-1 py-0.25 rounded border shrink-0 leading-none ${
                                            isPlacementActive
                                              ? "border-[var(--selected-border)] text-[var(--selected-text)] bg-transparent"
                                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] group-hover:border-white/25 group-hover:bg-white/10 group-hover:text-[var(--hover-text)]"
                                          }`}
                                        >
                                          {item.prefix}
                                        </span>
                                      </div>

                                      <div className="flex items-center gap-1.5 shrink-0">
                                        {shortcutKey && (
                                          <kbd
                                            title={`Keyboard shortcut: ${shortcutKey}`}
                                            className="px-1.5 py-0.5 rounded font-mono text-[9.5px] border leading-none"
                                            style={{
                                              backgroundColor: isPlacementActive
                                                ? "rgba(255,255,255,0.15)"
                                                : "var(--bg-elevated)",
                                              borderColor: isPlacementActive
                                                ? "var(--selected-border)"
                                                : "var(--border-subtle)",
                                              color: isPlacementActive
                                                ? "var(--selected-text)"
                                                : "var(--text-muted)",
                                            }}
                                          >
                                            {shortcutKey}
                                          </kbd>
                                        )}
                                        <span
                                          className={`text-[11px] font-mono font-medium shrink-0 ${
                                            isPlacementActive
                                              ? "text-[var(--selected-accent)]"
                                              : "text-[var(--accent-primary)] group-hover:text-[var(--hover-accent)]"
                                          }`}
                                        >
                                          {displayVal}
                                        </span>
                                      </div>
                                    </div>

                                    <div className="flex items-center justify-between gap-2 mt-0.5">
                                      <p
                                        className={`text-[10.5px] truncate leading-snug ${
                                          isPlacementActive
                                            ? "text-[var(--selected-muted-text)]"
                                            : "text-[var(--text-muted)] group-hover:text-[var(--hover-muted-text)]"
                                        }`}
                                      >
                                        {item.description}
                                      </p>
                                      <span
                                        className={`text-[9.5px] font-mono shrink-0 ${
                                          isPlacementActive
                                            ? "text-[var(--selected-muted-text)]"
                                            : "text-[var(--text-muted)] group-hover:text-[var(--hover-muted-text)]"
                                        }`}
                                      >
                                        {activeCategory === "All"
                                          ? `${shortCat} · ${item.terminalCount}T`
                                          : `${item.terminalCount}T`}
                                      </span>
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Active Selection Footer */}
            {selectedComponent && (
              <div
                className="px-3 py-2 border-t shrink-0 text-xs flex items-center justify-between gap-2"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  />
                  <span className="truncate text-[11px]" style={{ color: "var(--text-secondary)" }}>
                    Inspecting{" "}
                    <strong className="font-semibold" style={{ color: "var(--text-primary)" }}>
                      {selectedComponent.name}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectComponent(null)}
                  className="px-1.5 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium shrink-0 text-[var(--accent-primary)] cb-ghost-btn"
                >
                  Clear
                </button>
              </div>
            )}
          </>
        ) : (
          /* Workspace Tab: Active Circuit Component Index */
          <div className="flex-1 flex flex-col min-h-0">
            {/* Index Column Schema Header */}
            <div
              className="px-3 py-2 border-b grid grid-cols-[56px_1fr_auto] gap-2 text-[10px] font-semibold uppercase tracking-[0.06em] shrink-0"
              style={{
                backgroundColor: "var(--bg-inset)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-muted)",
              }}
            >
              <span>Ref</span>
              <span>Type</span>
              <span className="text-right">Value</span>
            </div>

            {placedComponents.length === 0 ? (
              <div className="flex-1 flex flex-col justify-center items-center p-6 text-center">
                <div
                  className="w-11 h-11 rounded-[var(--radius-card)] flex items-center justify-center border mb-3"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--accent-primary)",
                  }}
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="6" rx="1.5" />
                    <rect x="3" y="14" width="18" height="6" rx="1.5" />
                    <circle cx="7" cy="7" r="1" fill="currentColor" stroke="none" />
                    <circle cx="7" cy="17" r="1" fill="currentColor" stroke="none" />
                  </svg>
                </div>
                <h4 className="text-[12px] font-semibold" style={{ color: "var(--text-primary)" }}>
                  No Placed Components
                </h4>
                <p className="text-[11px] mt-1.5 leading-relaxed max-w-[220px]" style={{ color: "var(--text-muted)" }}>
                  Placed circuit instances will appear here by designator, type, and active value for quick canvas selection.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("components")}
                  className="mt-4 px-3 py-1.5 rounded-[var(--radius-control)] text-[11.5px] font-medium border cb-interactive"
                >
                  Browse Components
                </button>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                {placedComponents.map((comp) => {
                  const isSelected = comp.id === selectedComponentId;
                  return (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={() => onSelectPlacedComponent?.(comp.id)}
                      className="w-full px-3 py-2 text-left grid grid-cols-[56px_1fr_auto] items-center gap-2 text-xs transition-colors cursor-pointer select-none cb-interactive-surface"
                      style={{
                        backgroundColor: isSelected ? "var(--bg-elevated)" : undefined,
                        boxShadow: isSelected ? "inset 2px 0 0 0 var(--accent-primary)" : undefined,
                      }}
                      data-testid={`workspace-item-${comp.designator}`}
                    >
                      <span
                        className="px-1.5 py-0.5 rounded font-mono text-[11px] font-bold border inline-block w-fit"
                        style={{
                          backgroundColor: isSelected ? "var(--accent-muted)" : "var(--bg-inset)",
                          borderColor: isSelected ? "var(--accent-primary)" : "var(--border-strong)",
                          color: isSelected ? "var(--accent-primary)" : "var(--text-primary)",
                        }}
                      >
                        {comp.designator}
                      </span>
                      <span
                        className="truncate text-[11.5px]"
                        style={{
                          color: isSelected ? "var(--text-primary)" : "var(--text-secondary)",
                          fontWeight: isSelected ? 600 : 400,
                        }}
                      >
                        {formatComponentType(comp.type)}
                      </span>
                      <span
                        className="font-mono text-[11px] font-medium text-right truncate"
                        style={{
                          color: isSelected ? "var(--accent-primary)" : "var(--text-muted)",
                        }}
                      >
                        {formatComponentValue(comp)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
