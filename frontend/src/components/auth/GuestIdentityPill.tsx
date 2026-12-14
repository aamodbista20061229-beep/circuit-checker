import React, { useEffect, useState, useRef } from "react";
import { sessionManager } from "../../auth/sessionManager";
import type { SessionInfo } from "../../auth/types";

export interface GuestIdentityPillProps {
  effectiveRole?: "owner" | "editor" | "viewer" | "local";
  onSessionReset?: () => void;
}

export const GuestIdentityPill: React.FC<GuestIdentityPillProps> = ({
  effectiveRole = "local",
  onSessionReset,
}) => {
  const [session, setSession] = useState<SessionInfo | null>(sessionManager.getSession());
  const [isOpen, setIsOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = sessionManager.subscribe((newSession: SessionInfo | null) => {
      setSession(newSession);
    });
    // Ensure session is initialized
    sessionManager
      .getOrInitSession()
      .then(() => {
        setSession(sessionManager.getSession());
      })
      .catch(() => {
        // Offline or server unavailable: gracefully retain default or stored state
      });
    return unsub;
  }, []);

  // Close popover on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsEditingName(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayNameInput.trim()) return;

    try {
      setIsSaving(true);
      setError(null);
      await sessionManager.updateDisplayName(displayNameInput.trim());
      setIsEditingName(false);
    } catch (err) {
      setError((err as Error).message || "Failed to update display name");
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetSession = async () => {
    if (confirm("Reset guest identity? You will receive a new guest session.")) {
      await sessionManager.revokeSession();
      await sessionManager.getOrInitSession();
      setSession(sessionManager.getSession());
      setIsOpen(false);
      if (onSessionReset) onSessionReset();
    }
  };

  const currentDisplayName = session?.display_name || "Guest";
  const roleBadgeColor = {
    owner: "bg-purple-100 text-purple-700 border-purple-200",
    editor: "bg-blue-100 text-blue-700 border-blue-200",
    viewer: "bg-gray-100 text-gray-600 border-gray-200",
    local: "bg-emerald-50 text-emerald-700 border-emerald-200",
  }[effectiveRole];

  return (
    <div className="relative inline-block text-left" ref={popoverRef}>
      {/* Pill button in toolbar */}
      <button
        type="button"
        onClick={() => {
          setIsOpen(!isOpen);
          setDisplayNameInput(currentDisplayName);
        }}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition hover:bg-gray-50/80 cursor-pointer shadow-2xs"
        style={{
          borderColor: "var(--border-subtle, #e5e7eb)",
          backgroundColor: "var(--bg-surface, #ffffff)",
          color: "var(--text-primary, #374151)",
        }}
        title="Guest Identity & Collaboration Status"
        aria-expanded={isOpen}
      >
        <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
        <span className="max-w-[120px] truncate">{currentDisplayName}</span>
        <span
          className={`px-1.5 py-0.2 rounded-full text-[10px] uppercase font-bold border ${roleBadgeColor}`}
        >
          {effectiveRole}
        </span>
      </button>

      {/* Popover */}
      {isOpen && (
        <div
          className="absolute right-0 mt-2 w-72 rounded-xl border p-4 shadow-xl z-50 text-xs space-y-3"
          style={{
            backgroundColor: "var(--bg-surface, #ffffff)",
            borderColor: "var(--border-subtle, #e5e7eb)",
            color: "var(--text-primary, #111827)",
          }}
        >
          <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}>
            <span className="font-semibold text-gray-800">Guest Identity</span>
            <span className="text-[10.5px] text-gray-400 font-mono">
              {session?.session_id ? session.session_id.slice(0, 8) : "guest"}...
            </span>
          </div>

          {/* Edit Display Name */}
          {isEditingName ? (
            <form onSubmit={handleSaveDisplayName} className="space-y-2">
              <label className="block text-[11px] font-medium text-gray-600">
                Change Display Name
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  placeholder="Your Name"
                  maxLength={50}
                  className="w-full px-2 py-1 text-xs rounded border border-gray-300 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-2.5 py-1 text-xs font-semibold bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
                >
                  {isSaving ? "..." : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingName(false)}
                  className="px-2 py-1 text-xs border rounded text-gray-600 hover:bg-gray-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between">
              <div>
                <div className="text-gray-500 text-[11px]">Display Name</div>
                <div className="font-semibold text-gray-900">{currentDisplayName}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDisplayNameInput(currentDisplayName);
                  setIsEditingName(true);
                }}
                className="text-xs text-blue-600 hover:underline cursor-pointer"
              >
                Edit
              </button>
            </div>
          )}

          {error && <div className="text-red-500 text-[11px]">{error}</div>}

          {/* Collaboration Role Info */}
          <div className="rounded-lg bg-gray-50 p-2.5 border border-gray-100 text-[11px] space-y-1">
            <div className="flex justify-between">
              <span className="text-gray-500">Project Access:</span>
              <span className="font-semibold uppercase text-gray-800">{effectiveRole}</span>
            </div>
            {session?.expires_at && (
              <div className="flex justify-between">
                <span className="text-gray-500">Session Expiry:</span>
                <span className="text-gray-600">
                  {new Date(session.expires_at).toLocaleDateString()}
                </span>
              </div>
            )}
          </div>

          {/* Session Reset */}
          <div className="pt-1 border-t" style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}>
            <button
              type="button"
              onClick={handleResetSession}
              className="w-full text-left text-[11px] text-red-600 hover:text-red-700 hover:underline cursor-pointer"
            >
              Reset Guest Identity (New Session)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
