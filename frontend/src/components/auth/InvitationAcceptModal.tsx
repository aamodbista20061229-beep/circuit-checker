import React, { useState } from "react";
import type { InvitationPreview } from "../../auth/types";
import { acceptInvitation } from "../../api/invitationsApi";

export interface InvitationAcceptModalProps {
  open: boolean;
  token: string | null;
  preview: InvitationPreview | null;
  onAccepted: (targetProjectId?: string, targetWorkspaceId?: string) => Promise<void>;
  onCancel: () => void;
}

export const InvitationAcceptModal: React.FC<InvitationAcceptModalProps> = ({
  open,
  token,
  preview,
  onAccepted,
  onCancel,
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!open || !preview || !token) return null;

  const handleAccept = async () => {
    try {
      setIsSubmitting(true);
      setErrorMessage(null);

      const acceptRes = await acceptInvitation(token);
      await onAccepted(
        acceptRes.target_project_id || undefined,
        acceptRes.workspace_id || undefined
      );
    } catch (err) {
      setErrorMessage((err as Error).message || "Failed to accept invitation.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const isExpired = preview.expires_at ? new Date(preview.expires_at) < new Date() : false;
  const cannotAccept = isExpired;
  const targetType = preview.target_project_id ? "project" : "workspace";
  const targetName = preview.project_name || preview.workspace_name || "Shared Resource";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invitation-dialog-title"
    >
      <div
        className="w-full max-w-md rounded-xl border p-6 shadow-2xl space-y-4"
        style={{
          backgroundColor: "var(--bg-surface, #ffffff)",
          borderColor: "var(--border-subtle, #e5e7eb)",
          color: "var(--text-primary, #111827)",
        }}
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500/10 text-blue-600 font-bold text-lg">
            ✉
          </div>
          <div>
            <h2 id="invitation-dialog-title" className="text-base font-semibold">
              Project Invitation
            </h2>
            <p className="text-xs" style={{ color: "var(--text-secondary, #6b7280)" }}>
              {preview.inviter_display_name
                ? `${preview.inviter_display_name} invited you to collaborate`
                : "You have been invited to collaborate"}
            </p>
          </div>
        </div>

        <div
          className="rounded-lg border p-4 space-y-2 text-xs"
          style={{
            backgroundColor: "var(--bg-canvas, #f9fafb)",
            borderColor: "var(--border-subtle, #e5e7eb)",
          }}
        >
          <div className="flex justify-between">
            <span style={{ color: "var(--text-secondary, #6b7280)" }}>Target:</span>
            <span className="font-semibold text-gray-900">
              {targetName}
            </span>
          </div>

          <div className="flex justify-between">
            <span style={{ color: "var(--text-secondary, #6b7280)" }}>Type:</span>
            <span className="capitalize text-gray-800">{targetType}</span>
          </div>

          <div className="flex justify-between items-center">
            <span style={{ color: "var(--text-secondary, #6b7280)" }}>Role Granted:</span>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-blue-100 text-blue-800 uppercase tracking-wide">
              {preview.role}
            </span>
          </div>

          {preview.expires_at && (
            <div className="flex justify-between">
              <span style={{ color: "var(--text-secondary, #6b7280)" }}>Expires:</span>
              <span className={isExpired ? "text-red-600 font-semibold" : "text-gray-700"}>
                {new Date(preview.expires_at).toLocaleString()}
                {isExpired && " (Expired)"}
              </span>
            </div>
          )}

        </div>

        <p className="text-[11px] text-gray-500 leading-normal">
          Accepting this invitation will load the circuit into your active workspace. Any current unsaved work will be safely archived to your local backups.
        </p>

        {errorMessage && (
          <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600">
            {errorMessage}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="px-3 py-1.5 text-xs rounded border text-gray-700 hover:bg-gray-100 disabled:opacity-50"
            style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={isSubmitting || cannotAccept}
            onClick={handleAccept}
            className="px-4 py-1.5 text-xs font-semibold rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition shadow-xs"
          >
            {isSubmitting ? "Accepting..." : "Accept & Open"}
          </button>
        </div>
      </div>
    </div>
  );
};
