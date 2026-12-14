import React, { useState } from "react";
import { sessionManager } from "../../auth/sessionManager";
import type { ClaimProjectsResponse } from "../../api/projectsApi";

export interface ClaimProjectsModalProps {
  open: boolean;
  guestToken?: string | null;
  onClose: () => void;
  onClaimSuccess?: (response: ClaimProjectsResponse) => void;
}

export const ClaimProjectsModal: React.FC<ClaimProjectsModalProps> = ({
  open,
  guestToken,
  onClose,
  onClaimSuccess,
}) => {
  const [tokenInput, setTokenInput] = useState(guestToken || "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<ClaimProjectsResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!open) return null;

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = (tokenInput || guestToken || "").trim();
    if (!token) {
      setErrorMessage("Please enter or verify the guest session token.");
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      const res = await sessionManager.claimProjects(token);
      setResult(res);
      if (onClaimSuccess) {
        onClaimSuccess(res);
      }
    } catch (err: unknown) {
      setErrorMessage((err as Error)?.message || "Failed to claim projects from guest session.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="claim-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl border p-6 shadow-2xl relative space-y-4"
        style={{
          backgroundColor: "var(--bg-surface, #ffffff)",
          borderColor: "var(--border-subtle, #e5e7eb)",
          color: "var(--text-primary, #111827)",
        }}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition"
          aria-label="Close"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <div>
          <h2 id="claim-modal-title" className="text-base font-bold">
            Claim Guest Projects
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            Transfer circuits created anonymously during guest sessions directly into your permanent user account.
          </p>
        </div>

        {errorMessage && (
          <div className="rounded-lg p-3 text-xs bg-red-50 border border-red-200 text-red-700">
            {errorMessage}
          </div>
        )}

        {result ? (
          <div className="space-y-4 py-2">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-xs">
                <svg className="w-4 h-4 text-emerald-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                <span>Successfully claimed {result.claimed_count} project{result.claimed_count === 1 ? "" : "s"}!</span>
              </div>
              {result.projects.length > 0 && (
                <ul className="text-[11px] list-disc list-inside space-y-1 text-emerald-800">
                  {result.projects.map((p) => (
                    <li key={p.id}>
                      <span className="font-medium">{p.name}</span>
                      {p.name !== p.original_name && (
                        <span className="text-gray-500"> (renamed to resolve collision)</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 px-4 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleClaim} className="space-y-4">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-gray-700">
                Guest Session Token
              </label>
              <input
                type="text"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Session token (auto-detected or paste here)"
                required
                className="w-full px-3 py-2 rounded-lg border text-xs font-mono focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                style={{
                  borderColor: "var(--border-subtle, #e5e7eb)",
                  backgroundColor: "var(--bg-canvas, #f9fafb)",
                }}
              />
              <p className="text-[10px] text-gray-400">
                Projects and revisions will be moved to your primary workspace. Any duplicate names will have &apos;(Claimed)&apos; appended safely.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-xl border text-xs font-medium hover:bg-gray-50 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition shadow-xs disabled:opacity-50"
              >
                {isSubmitting ? "Claiming..." : "Transfer Projects"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
