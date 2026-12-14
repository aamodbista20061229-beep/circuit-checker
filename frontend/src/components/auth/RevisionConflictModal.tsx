import React, { useState } from "react";
import type { ProjectDocument } from "../../types/project";

export interface RevisionConflictModalProps {
  open: boolean;
  conflictDetails: {
    remoteDoc: ProjectDocument;
    remoteRevision: number;
    archiveKey: string;
  } | null;
  canReplaceRemote?: boolean;
  onFork: () => Promise<void>;
  onLoadRemote: () => Promise<void>;
  onReplaceRemote: () => Promise<void>;
  onExportDraft?: () => void;
  onCancel?: () => void;
}

export const RevisionConflictModal: React.FC<RevisionConflictModalProps> = ({
  open,
  conflictDetails,
  canReplaceRemote = true,
  onFork,
  onLoadRemote,
  onReplaceRemote,
  onExportDraft,
  onCancel,
}) => {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!open || !conflictDetails) return null;

  const handleAction = async (actionName: string, actionFn: () => Promise<void>) => {
    try {
      setBusyAction(actionName);
      setErrorMessage(null);
      await actionFn();
    } catch (err) {
      setErrorMessage((err as Error).message || "An error occurred while resolving conflict.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-dialog-title"
    >
      <div
        className="w-full max-w-lg rounded-xl border p-6 shadow-2xl space-y-4"
        style={{
          backgroundColor: "var(--bg-surface, #ffffff)",
          borderColor: "var(--border-subtle, #e5e7eb)",
          color: "var(--text-primary, #111827)",
        }}
      >
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 font-bold">
            !
          </div>
          <div>
            <h2 id="conflict-dialog-title" className="text-base font-semibold">
              Revision Conflict Detected
            </h2>
            <p className="text-xs" style={{ color: "var(--text-secondary, #6b7280)" }}>
              A newer revision (r{conflictDetails.remoteRevision}) exists on the server.
            </p>
          </div>
        </div>

        <div
          className="rounded-lg p-3 text-xs leading-relaxed border"
          style={{
            backgroundColor: "var(--bg-canvas, #f9fafb)",
            borderColor: "var(--border-subtle, #e5e7eb)",
            color: "var(--text-secondary, #4b5563)",
          }}
        >
          <p className="mb-2">
            Another collaborator or session updated this project while you were editing.
          </p>
          <p className="font-medium text-emerald-700">
            ✓ Your local changes were safely preserved to IndexedDB:
          </p>
          <code className="mt-1 block select-all font-mono text-[11px] text-gray-500 break-all">
            {conflictDetails.archiveKey}
          </code>
        </div>

        {errorMessage && (
          <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600">
            {errorMessage}
          </div>
        )}

        <div className="space-y-2 pt-2">
          {/* Action 1: Fork */}
          <button
            type="button"
            disabled={!!busyAction}
            onClick={() => handleAction("fork", onFork)}
            className="w-full flex flex-col items-start p-3 rounded-lg border text-left transition hover:border-blue-500 hover:bg-blue-50/50 disabled:opacity-50"
            style={{
              borderColor: "var(--border-subtle, #e5e7eb)",
              backgroundColor: "var(--bg-surface, #ffffff)",
            }}
          >
            <span className="text-sm font-semibold text-blue-600">
              {busyAction === "fork" ? "Forking..." : "1. Fork as New Project (Recommended)"}
            </span>
            <span className="text-xs text-gray-500">
              Save your local changes as a separate copy in your workspace.
            </span>
          </button>

          {/* Action 2: Load Remote */}
          <button
            type="button"
            disabled={!!busyAction}
            onClick={() => handleAction("load", onLoadRemote)}
            className="w-full flex flex-col items-start p-3 rounded-lg border text-left transition hover:border-gray-400 hover:bg-gray-50/50 disabled:opacity-50"
            style={{
              borderColor: "var(--border-subtle, #e5e7eb)",
              backgroundColor: "var(--bg-surface, #ffffff)",
            }}
          >
            <span className="text-sm font-semibold" style={{ color: "var(--text-primary, #111827)" }}>
              {busyAction === "load" ? "Loading..." : "2. Load Remote Version"}
            </span>
            <span className="text-xs text-gray-500">
              Discard active canvas changes and view the latest remote version. (Your local changes remain safely archived).
            </span>
          </button>

          {/* Action 3: Replace Remote */}
          {canReplaceRemote && (
            <button
              type="button"
              disabled={!!busyAction}
              onClick={() => handleAction("replace", onReplaceRemote)}
              className="w-full flex flex-col items-start p-3 rounded-lg border text-left transition hover:border-red-400 hover:bg-red-50/40 disabled:opacity-50"
              style={{
                borderColor: "var(--border-subtle, #e5e7eb)",
                backgroundColor: "var(--bg-surface, #ffffff)",
              }}
            >
              <span className="text-sm font-semibold text-red-600">
                {busyAction === "replace" ? "Replacing..." : "3. Replace Remote Version"}
              </span>
              <span className="text-xs text-gray-500">
                Overwrite remote revision r{conflictDetails.remoteRevision} with your active canvas state.
              </span>
            </button>
          )}
        </div>

        {onCancel && (
          <div className="flex justify-between items-center pt-2">
            {onExportDraft && (
              <button
                type="button"
                onClick={onExportDraft}
                className="px-3 py-1.5 text-xs rounded border border-blue-200 text-blue-700 bg-blue-50/50 hover:bg-blue-100/50"
              >
                📥 Download Draft (.json)
              </button>
            )}
            <button
              type="button"
              disabled={!!busyAction}
              onClick={onCancel}
              className="px-3 py-1.5 text-xs rounded border text-gray-600 hover:bg-gray-100 disabled:opacity-50 ml-auto"
              style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
