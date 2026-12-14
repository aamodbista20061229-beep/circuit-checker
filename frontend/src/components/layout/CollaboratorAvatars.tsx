import React from "react";
import type { RemoteCollaborator } from "../../services/collaborationWsService";
import { Tooltip } from "../ui/Tooltip";

export interface CollaboratorAvatarsProps {
  collaborators: RemoteCollaborator[];
  connectionStatus?: "disconnected" | "connecting" | "connected";
}

export const CollaboratorAvatars: React.FC<CollaboratorAvatarsProps> = ({
  collaborators,
  connectionStatus = "connected",
}) => {
  if (connectionStatus !== "connected" && collaborators.length === 0) {
    return null;
  }

  const visibleCollaborators = collaborators.slice(0, 4);
  const overflowCount = collaborators.length - visibleCollaborators.length;

  return (
    <div
      data-testid="collaborator-avatars"
      className="flex items-center -space-x-1.5 overflow-hidden"
    >
      {visibleCollaborators.map((c) => {
        const initial = (c.userName || "G").charAt(0).toUpperCase();
        return (
          <Tooltip
            key={c.clientInstanceId}
            content={`${c.userName} (${c.role || "viewer"})`}
            position="bottom"
          >
            <div
              data-testid={`avatar-${c.clientInstanceId}`}
              className="relative w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white ring-2 ring-[var(--bg-panel)] cursor-default select-none shadow-sm"
              style={{ backgroundColor: c.color }}
            >
              {initial}
              <span className="absolute bottom-0 right-0 w-1.5 h-1.5 rounded-full bg-emerald-500 ring-1 ring-[var(--bg-panel)]" />
            </div>
          </Tooltip>
        );
      })}

      {overflowCount > 0 && (
        <Tooltip content={`${overflowCount} more collaborators`} position="bottom">
          <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-medium bg-[var(--bg-canvas)] text-[var(--text-secondary)] ring-2 ring-[var(--bg-panel)] select-none">
            +{overflowCount}
          </div>
        </Tooltip>
      )}
    </div>
  );
};
