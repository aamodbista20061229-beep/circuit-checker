import React, { useState } from "react";
import type { ProjectDocument } from "../../types/project";
import { publishProject } from "../../services/projectSyncService";
import { createProjectInvitation } from "../../api/invitationsApi";

export interface ShareProjectModalProps {
  open: boolean;
  projectDoc: ProjectDocument;
  onClose: () => void;
  onProjectUpdated: (updatedDoc: ProjectDocument) => void;
}

export const ShareProjectModal: React.FC<ShareProjectModalProps> = ({
  open,
  projectDoc,
  onClose,
  onProjectUpdated,
}) => {
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [durationDays, setDurationDays] = useState<number>(7); // 7 days default
  const [isGenerating, setIsGenerating] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!open) return null;

  const handleGenerateLink = async () => {
    try {
      setIsGenerating(true);
      setErrorMessage(null);
      setShareUrl(null);
      setCopied(false);

      let currentDoc = projectDoc;

      // If the project is not published yet, publish it first
      if (!currentDoc.sync) {
        currentDoc = await publishProject(currentDoc);
        onProjectUpdated(currentDoc);
      }

      if (!currentDoc.sync) {
        throw new Error("Unable to publish project to backend.");
      }

      const invitation = await createProjectInvitation(currentDoc.sync.backendProjectId, {
        role,
        expiry_days: durationDays > 0 ? durationDays : null,
      });

      const origin = window.location.origin;
      const path = window.location.pathname || "/";
      const fullUrl = `${origin}${path}#invite=${invitation.invitation_token}`;
      setShareUrl(fullUrl);
    } catch (err) {
      setErrorMessage((err as Error).message || "Failed to generate share link.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
      setCopied(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-dialog-title"
    >
      <div
        className="w-full max-w-md rounded-xl border p-6 shadow-2xl space-y-4"
        style={{
          backgroundColor: "var(--bg-surface, #ffffff)",
          borderColor: "var(--border-subtle, #e5e7eb)",
          color: "var(--text-primary, #111827)",
        }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 id="share-dialog-title" className="text-base font-semibold">
              Share Project
            </h2>
            <p className="text-xs" style={{ color: "var(--text-secondary, #6b7280)" }}>
              Invite collaborators to view or edit &ldquo;{projectDoc.project.name}&rdquo;
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-sm px-1.5 py-0.5 rounded"
          >
            ✕
          </button>
        </div>

        {!projectDoc.sync && (
          <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-700">
            This project is currently stored locally in your browser. Generating a share link will automatically publish it to the backend.
          </div>
        )}

        <div className="space-y-3 pt-1">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Collaborator Role
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRole("editor")}
                className={`px-3 py-2 text-xs rounded-lg border font-medium text-left transition ${
                  role === "editor"
                    ? "border-blue-600 bg-blue-50/50 text-blue-700"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                <div className="font-semibold">Editor</div>
                <div className="text-[10.5px] text-gray-500">Can view, edit, & run simulations</div>
              </button>
              <button
                type="button"
                onClick={() => setRole("viewer")}
                className={`px-3 py-2 text-xs rounded-lg border font-medium text-left transition ${
                  role === "viewer"
                    ? "border-blue-600 bg-blue-50/50 text-blue-700"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                <div className="font-semibold">Viewer</div>
                <div className="text-[10.5px] text-gray-500">Read-only access to circuit</div>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Link Expiration
            </label>
            <select
              value={durationDays}
              onChange={(e) => setDurationDays(Number(e.target.value))}
              className="w-full text-xs rounded-lg border border-gray-300 p-2 bg-white text-gray-800"
            >
              <option value={1}>24 Hours</option>
              <option value={7}>7 Days (Recommended)</option>
              <option value={30}>30 Days</option>
              <option value={0}>No Expiration</option>
            </select>
          </div>
        </div>

        {errorMessage && (
          <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600">
            {errorMessage}
          </div>
        )}

        {shareUrl ? (
          <div className="space-y-2 pt-2 border-t border-gray-100">
            <label className="block text-xs font-medium text-gray-700">
              Shareable Link (Secret Token in Hash)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="w-full text-xs rounded-lg border border-gray-300 px-3 py-2 bg-gray-50 font-mono text-gray-700 select-all"
              />
              <button
                type="button"
                onClick={handleCopy}
                className={`px-4 py-2 text-xs font-semibold rounded transition whitespace-nowrap ${
                  copied
                    ? "bg-emerald-600 text-white"
                    : "bg-blue-600 text-white hover:bg-blue-700"
                }`}
              >
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>
            <p className="text-[10.5px] text-gray-500">
              Anyone with this link can join with {role} access. The token is never sent in URL paths to prevent proxy logging.
            </p>
          </div>
        ) : (
          <div className="pt-2">
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleGenerateLink}
              className="w-full py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition shadow-xs"
            >
              {isGenerating ? "Generating Share Link..." : "Generate Share Link"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
