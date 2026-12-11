import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { COMPONENT_CATALOG } from "../../data/componentCatalog";
import { ComponentCatalogItem, ComponentType } from "../../types/workspace";
import { SchematicSymbol } from "../symbols/SchematicSymbols";
import { MathFormattedText } from "../../utils/mathTypography";
import "./ComponentBrowserModal.css";

export interface ComponentBrowserModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectComponent: (item: ComponentCatalogItem) => void;
  activePlacementItemId?: string | null;
}

const CATEGORIES = [
  { id: "all", label: "All (8)" },
  { id: "passives", label: "Passives (3)" },
  { id: "sources", label: "Sources (4)" },
  { id: "connections", label: "Connections (1)" },
] as const;

type CategoryFilter = (typeof CATEGORIES)[number]["id"];

const SHORTCUT_TO_TYPE: Record<string, ComponentType> = {
  "1": "RESISTOR",
  "2": "CAPACITOR",
  "3": "INDUCTOR",
  "4": "DC_VOLTAGE_SOURCE",
  "5": "AC_VOLTAGE_SOURCE",
  "6": "DC_CURRENT_SOURCE",
  "7": "AC_CURRENT_SOURCE",
  "8": "SWITCH",
  "0": "GROUND",
};

const TYPE_TO_SHORTCUT: Record<ComponentType, string> = {
  RESISTOR: "1",
  CAPACITOR: "2",
  INDUCTOR: "3",
  DC_VOLTAGE_SOURCE: "4",
  AC_VOLTAGE_SOURCE: "5",
  DC_CURRENT_SOURCE: "6",
  AC_CURRENT_SOURCE: "7",
  SWITCH: "8",
  GROUND: "0",
};

export const ComponentBrowserModal: React.FC<ComponentBrowserModalProps> = ({
  isOpen,
  onClose,
  onSelectComponent,
  activePlacementItemId,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>("all");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const modalContainerRef = useRef<HTMLDivElement>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);

  // Filter components according to query and category
  const filteredComponents = useMemo(() => {
    let items = COMPONENT_CATALOG;

    // Filter by Category
    if (selectedCategory === "passives") {
      items = items.filter((c) => c.category === "Basic Components");
    } else if (selectedCategory === "sources") {
      items = items.filter((c) => c.category === "Sources");
    } else if (selectedCategory === "connections") {
      items = items.filter((c) => c.category === "Connections");
    }

    // Filter by Search Query
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;

    return items.filter((item) => {
      const nameMatch = item.name.toLowerCase().includes(q);
      const prefixMatch = item.prefix.toLowerCase() === q;
      const typeMatch = item.type.toLowerCase().includes(q);
      const descMatch = item.description.toLowerCase().includes(q);
      const keywordMatch = item.keywords.some((kw) => kw.toLowerCase().includes(q));
      return nameMatch || prefixMatch || typeMatch || descMatch || keywordMatch;
    });
  }, [searchQuery, selectedCategory]);

  // Keep highlightedIndex in valid range
  useEffect(() => {
    if (highlightedIndex >= filteredComponents.length) {
      setHighlightedIndex(Math.max(0, filteredComponents.length - 1));
    }
  }, [filteredComponents.length, highlightedIndex]);

  // Manage Native `inert` attribute on `#root` and focus lifecycle
  useEffect(() => {
    if (!isOpen) return;

    // 1. Snapshot previous focus and previous inert / aria-hidden values
    triggerElementRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const rootEl = document.getElementById("root");
    const prevInert = rootEl?.hasAttribute("inert") ? rootEl.getAttribute("inert") : null;
    const prevAriaHidden = rootEl?.hasAttribute("aria-hidden")
      ? rootEl.getAttribute("aria-hidden")
      : null;

    // 2. Set inert and aria-hidden on #root
    if (rootEl) {
      rootEl.setAttribute("inert", "");
      rootEl.setAttribute("aria-hidden", "true");
    }

    // 3. Reset internal modal state and focus search input
    setSearchQuery("");
    setSelectedCategory("all");
    setHighlightedIndex(0);

    const rafId = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    // 4. Cleanup on close or unmount
    return () => {
      cancelAnimationFrame(rafId);
      if (rootEl) {
        if (prevInert !== null) {
          rootEl.setAttribute("inert", prevInert);
        } else {
          rootEl.removeAttribute("inert");
        }

        if (prevAriaHidden !== null) {
          rootEl.setAttribute("aria-hidden", prevAriaHidden);
        } else {
          rootEl.removeAttribute("aria-hidden");
        }
      }
    };
  }, [isOpen]);

  const handleSelect = useCallback(
    (item: ComponentCatalogItem) => {
      onSelectComponent(item);
      onClose();
    },
    [onSelectComponent, onClose],
  );

  // Tab key focus trapping inside the modal dialog
  const handleModalKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;

    const container = modalContainerRef.current;
    if (!container) return;

    const focusableSelectors =
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusableElements = Array.from(
      container.querySelectorAll<HTMLElement>(focusableSelectors),
    );

    if (focusableElements.length === 0) return;

    const firstEl = focusableElements[0];
    const lastEl = focusableElements[focusableElements.length - 1];

    if (e.shiftKey) {
      if (document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      }
    } else {
      if (document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    }
  };

  // Keyboard navigation inside search input (Arrow keys & Enter)
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < filteredComponents.length - 1 ? prev + 1 : 0,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : Math.max(0, filteredComponents.length - 1),
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filteredComponents.length > 0 && filteredComponents[highlightedIndex]) {
        handleSelect(filteredComponents[highlightedIndex]);
      }
    }
  };

  // Number shortcuts (1-7, 0) and arrow navigation when list container is focused
  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Quick select via digits 1-7, 0
    if (e.key in SHORTCUT_TO_TYPE) {
      e.preventDefault();
      const targetType = SHORTCUT_TO_TYPE[e.key];
      const found = COMPONENT_CATALOG.find((c) => c.type === targetType);
      if (found) {
        handleSelect(found);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < filteredComponents.length - 1 ? prev + 1 : 0,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : Math.max(0, filteredComponents.length - 1),
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filteredComponents.length > 0 && filteredComponents[highlightedIndex]) {
        handleSelect(filteredComponents[highlightedIndex]);
      }
    } else if (e.key === "Home") {
      e.preventDefault();
      setHighlightedIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setHighlightedIndex(Math.max(0, filteredComponents.length - 1));
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      className="component-browser-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      data-testid="component-browser-backdrop"
    >
      <div
        ref={modalContainerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Component Browser"
        aria-labelledby="component-browser-title"
        aria-describedby="component-browser-desc"
        className="component-browser-modal"
        onKeyDown={handleModalKeyDown}
        data-testid="component-browser-modal"
      >
        {/* Hidden screen-reader description */}
        <span id="component-browser-desc" className="sr-only">
          MATLAB-style component browser. Use search input or category filters to find components. Use arrow keys to navigate and Enter to select. Digits 1-7 and 0 quick-select when navigating the list.
        </span>

        {/* Header & Search */}
        <div className="component-browser-header">
          <div className="component-browser-title-row">
            <h2 id="component-browser-title" className="component-browser-title">
              <svg
                className="w-4 h-4"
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
              Component Browser
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-[var(--radius-control)] cb-ghost-btn"
              aria-label="Close Component Browser"
              data-testid="component-browser-close-btn"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          <div className="component-browser-search-container">
            <svg
              className="w-4 h-4 text-[var(--text-muted)] shrink-0"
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
              className="component-browser-search-input"
              placeholder="Search components by name, prefix, or keyword..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHighlightedIndex(0);
              }}
              onKeyDown={handleSearchKeyDown}
              aria-label="Search components"
              data-testid="component-browser-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setHighlightedIndex(0);
                  searchInputRef.current?.focus();
                }}
                className="p-0.5 rounded-[var(--radius-control)] cb-ghost-btn"
                aria-label="Clear Search Input"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Categories Bar */}
        <div className="component-browser-categories" role="group" aria-label="Filter by category">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`component-browser-category-chip ${selectedCategory === cat.id ? "active" : ""}`}
              onClick={() => {
                setSelectedCategory(cat.id);
                setHighlightedIndex(0);
              }}
              data-testid={`category-chip-${cat.id}`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Component List */}
        <div
          ref={listContainerRef}
          role="listbox"
          tabIndex={0}
          aria-label="Available components"
          className="component-browser-list"
          onKeyDown={handleListKeyDown}
          data-testid="component-browser-list"
        >
          {filteredComponents.length === 0 ? (
            <div className="component-browser-empty">
              No components match &ldquo;{searchQuery}&rdquo;. Available types: R, L, C, V, I, GND.
            </div>
          ) : (
            filteredComponents.map((item, index) => {
              const isSelected = activePlacementItemId === item.id;
              const isHighlighted = highlightedIndex === index;
              const shortcut = TYPE_TO_SHORTCUT[item.type];

              return (
                <div
                  key={item.id}
                  role="option"
                  aria-selected={isSelected}
                  aria-label={item.name}
                  className={`component-browser-item ${isHighlighted ? "highlighted" : ""} ${isSelected ? "selected" : ""}`}
                  onClick={() => handleSelect(item)}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  data-testid={`component-card-${item.id}`}
                >
                  <div className="component-browser-item-left">
                    <div className="component-browser-symbol">
                      <SchematicSymbol type={item.type} className="w-10 h-6" />
                    </div>
                    <div className="component-browser-info">
                      <span className="component-browser-name">{item.name}</span>
                      <span className="component-browser-desc">{item.description}</span>
                    </div>
                  </div>
                  <div className="component-browser-item-right">
                    {isSelected && (
                      <span className="component-browser-active-badge">Active</span>
                    )}
                    <span className="component-browser-type-badge">
                      <MathFormattedText text={item.prefix} />
                    </span>
                    {shortcut && (
                      <span className="component-browser-shortcut-badge" title={`Shortcut: ${shortcut}`}>
                        {shortcut}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="component-browser-footer">
          <div className="component-browser-hints">
            <span className="component-browser-hint">
              <kbd>â†‘</kbd> <kbd>â†“</kbd> Navigate
            </span>
            <span className="component-browser-hint">
              <kbd>Enter</kbd> Select &amp; Place
            </span>
            <span className="component-browser-hint">
              <kbd>1-7, 0</kbd> Quick Select
            </span>
          </div>
          <span className="component-browser-hint">
            <kbd>Esc</kbd> Close
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
};
