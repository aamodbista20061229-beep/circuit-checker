import React, { useEffect, useState, useRef } from "react";
import { sessionManager } from "../../auth/sessionManager";
import type { SessionInfo, UserInfo } from "../../auth/types";
import { GuestIdentityPill } from "./GuestIdentityPill";

export interface UserAccountMenuProps {
  effectiveRole?: "owner" | "editor" | "viewer" | "local";
  onOpenAuthModal?: (mode?: "login" | "register") => void;
  onNavigateDashboard?: () => void;
  onNavigateEditor?: () => void;
  onOpenClaimModal?: () => void;
  onSessionReset?: () => void;
}

export const UserAccountMenu: React.FC<UserAccountMenuProps> = ({
  effectiveRole = "local",
  onOpenAuthModal,
  onNavigateDashboard,
  onNavigateEditor,
  onOpenClaimModal,
  onSessionReset,
}) => {
  const [, setSession] = useState<SessionInfo | null>(sessionManager.getSession());
  const [user, setUser] = useState<UserInfo | null>(sessionManager.getUser());
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = sessionManager.subscribe((newSession) => {
      setSession(newSession);
      setUser(sessionManager.getUser());
    });
    return unsub;
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const handleSignOut = async () => {
    setIsOpen(false);
    await sessionManager.logout();
    if (onSessionReset) onSessionReset();
  };

  // If user is not authenticated (anonymous guest)
  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <GuestIdentityPill
          effectiveRole={effectiveRole}
          onSessionReset={onSessionReset}
        />
        {onOpenAuthModal && (
          <button
            type="button"
            data-testid="account-menu-signin"
            onClick={() => onOpenAuthModal("login")}
            className="h-7 px-2.5 flex items-center gap-1 rounded-md text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition shadow-2xs cursor-pointer"
            title="Sign in or register to save your circuits"
          >
            <span>Sign In</span>
          </button>
        )}
      </div>
    );
  }

  // Get user initials
  const initials = user.display_name
    ? user.display_name
        .split(" ")
        .map((n) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "U";

  const roleBadgeColor = {
    owner: "bg-purple-100 text-purple-700 border-purple-200",
    editor: "bg-blue-100 text-blue-700 border-blue-200",
    viewer: "bg-gray-100 text-gray-600 border-gray-200",
    local: "bg-emerald-50 text-emerald-700 border-emerald-200",
  }[effectiveRole];

  return (
    <div className="relative inline-block text-left" ref={menuRef}>
      <button
        type="button"
        data-testid="user-account-dropdown-toggle"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 px-2 py-1 rounded-full border text-xs font-medium transition hover:bg-gray-50/80 cursor-pointer shadow-2xs"
        style={{
          borderColor: "var(--border-subtle, #e5e7eb)",
          backgroundColor: "var(--bg-surface, #ffffff)",
          color: "var(--text-primary, #374151)",
        }}
        aria-expanded={isOpen}
        title="User Account"
      >
        <div className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-[10px]">
          {initials}
        </div>
        <span className="max-w-[110px] truncate">{user.display_name}</span>
        <span className={`px-1.5 py-0.2 rounded-full text-[10px] uppercase font-bold border ${roleBadgeColor}`}>
          {effectiveRole}
        </span>
      </button>

      {isOpen && (
        <div
          className="absolute right-0 mt-2 w-64 rounded-xl border p-3 shadow-xl z-50 text-xs space-y-2 animate-in fade-in duration-150"
          style={{
            backgroundColor: "var(--bg-surface, #ffffff)",
            borderColor: "var(--border-subtle, #e5e7eb)",
            color: "var(--text-primary, #111827)",
          }}
        >
          {/* User Details */}
          <div className="px-2 py-1.5 border-b" style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}>
            <div className="font-semibold text-gray-900 truncate">{user.display_name}</div>
            <div className="text-[11px] text-gray-500 truncate">{user.email}</div>
          </div>

          {/* Navigation Links */}
          <div className="space-y-0.5">
            {onNavigateDashboard && (
              <button
                type="button"
                data-testid="account-menu-dashboard"
                onClick={() => {
                  setIsOpen(false);
                  onNavigateDashboard();
                }}
                className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-gray-100 flex items-center gap-2 transition cursor-pointer"
              >
                <svg className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                </svg>
                <span>My Projects Dashboard</span>
              </button>
            )}

            {onNavigateEditor && (
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onNavigateEditor();
                }}
                className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-gray-100 flex items-center gap-2 transition cursor-pointer"
              >
                <svg className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
                <span>Circuit Editor</span>
              </button>
            )}

            {onOpenClaimModal && (
              <button
                type="button"
                data-testid="account-menu-claim"
                onClick={() => {
                  setIsOpen(false);
                  onOpenClaimModal();
                }}
                className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-gray-100 flex items-center gap-2 transition cursor-pointer"
              >
                <svg className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />
                </svg>
                <span>Claim Guest Projects</span>
              </button>
            )}
          </div>

          <div className="pt-1 border-t" style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}>
            <button
              type="button"
              data-testid="account-menu-signout"
              onClick={handleSignOut}
              className="w-full text-left px-2 py-1.5 rounded-lg text-red-600 hover:bg-red-50 flex items-center gap-2 transition cursor-pointer font-medium"
            >
              <svg className="w-4 h-4 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
