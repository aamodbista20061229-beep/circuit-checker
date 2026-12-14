import React from "react";
import type { RemoteCollaborator } from "../../services/collaborationWsService";

export interface RemoteCursorsOverlayProps {
  collaborators: RemoteCollaborator[];
}

export const RemoteCursorsOverlay: React.FC<RemoteCursorsOverlayProps> = ({ collaborators }) => {
  if (!collaborators || collaborators.length === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none select-none">
      {collaborators.map((c) => {
        if (!c.cursor) return null;

        return (
          <div
            key={c.clientInstanceId}
            data-testid={`remote-cursor-${c.clientInstanceId}`}
            className="absolute transition-transform duration-75 ease-out pointer-events-none z-30"
            style={{
              left: c.cursor.x,
              top: c.cursor.y,
              transform: "translate(0, 0)",
            }}
          >
            {/* Custom arrow pointer with collaborator color */}
            <svg
              className="w-4 h-4 drop-shadow-md"
              viewBox="0 0 24 24"
              fill={c.color}
              stroke="white"
              strokeWidth="1.5"
              strokeLinejoin="round"
            >
              <polygon points="0 0, 0 17, 4.5 12.5, 9.5 22, 12.5 20.5, 7.5 11, 13.5 11" />
            </svg>

            {/* Name label badge */}
            <div
              className="mt-0.5 ml-3 px-1.5 py-0.5 rounded text-[10px] font-semibold text-white whitespace-nowrap shadow-sm"
              style={{ backgroundColor: c.color }}
            >
              {c.userName}
              {c.role && c.role !== "editor" && (
                <span className="opacity-80 font-normal ml-1 text-[9px]">({c.role})</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
