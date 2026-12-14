import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface RenameNodeDialogProps {
  isOpen: boolean;
  nodeId: string;
  anchor: string;
  currentName: string;
  onClose: () => void;
  onSave: (newName: string) => void;
}

export const RenameNodeDialog: React.FC<RenameNodeDialogProps> = ({
  isOpen,
  nodeId,
  anchor,
  currentName,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(currentName);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setName(currentName);
      setError(null);
      // Focus input on open
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
    }
  }, [isOpen, currentName]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();

    if (trimmed.length > 32) {
      setError("Node name must be 32 characters or fewer.");
      return;
    }

    // Alphanumeric, underscores, hyphens, and spaces
    if (trimmed && !/^[\w\-\s]+$/.test(trimmed)) {
      setError("Node name may only contain letters, numbers, spaces, underscores, and hyphens.");
      return;
    }

    onSave(trimmed);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 select-none"
      onClick={onClose}
      onKeyDown={handleKeyDown}
      data-testid="rename-node-backdrop"
    >
      <div
        className="w-full max-w-sm rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl p-4 flex flex-col gap-3.5"
        onClick={(e) => e.stopPropagation()}
        data-testid="rename-node-dialog"
      >
        <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
          <div className="flex flex-col">
            <span className="font-semibold text-sm">Rename Electrical Node</span>
            <span className="text-[10px] text-[var(--text-muted)] font-mono">
              Anchor: {anchor} ({nodeId})
            </span>
          </div>
          <button
            onClick={onClose}
            className="w-6 h-6 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors text-sm"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cb-rename-node-input"
              className="text-xs font-medium text-[var(--text-secondary)]"
            >
              Node Label (e.g. V_IN, V_OUT, N_MID)
            </label>
            <input
              id="cb-rename-node-input"
              ref={inputRef}
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder={nodeId}
              maxLength={32}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] font-mono focus:outline-none focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] transition-colors"
              data-testid="rename-node-input"
            />
            {error && (
              <span className="text-[11px] text-[var(--danger,#ef4444)] font-medium">
                {error}
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1 border-t border-[var(--border-subtle)]">
            {currentName && (
              <button
                type="button"
                onClick={() => {
                  onSave("");
                  onClose();
                }}
                className="px-2.5 py-1.5 text-xs rounded-lg text-[var(--text-muted)] hover:text-[var(--danger,#ef4444)] hover:bg-[var(--bg-elevated)] transition-colors mr-auto"
                data-testid="rename-node-reset-btn"
              >
                Reset Default
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors"
              data-testid="rename-node-cancel-btn"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs rounded-lg bg-[var(--accent-primary)] text-black font-semibold hover:opacity-90 transition-opacity"
              data-testid="rename-node-submit-btn"
            >
              Save Name
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
};
