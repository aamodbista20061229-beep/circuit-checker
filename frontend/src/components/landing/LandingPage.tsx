import React, { useEffect, useState } from "react";
import { LivingLogo } from "../layout/LivingLogo";
import { sessionManager } from "../../auth/sessionManager";
import type { UserInfo } from "../../auth/types";
import { useTheme } from "../../context/ThemeContext";

export interface LandingPageProps {
  onNavigateEditor: () => void;
  onNavigateDashboard: () => void;
  onOpenAuthModal: (mode?: "login" | "register") => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onNavigateEditor,
  onNavigateDashboard,
  onOpenAuthModal,
}) => {
  const { theme, toggleTheme } = useTheme();
  const [user, setUser] = useState<UserInfo | null>(sessionManager.getUser());

  useEffect(() => {
    const unsub = sessionManager.subscribe(() => {
      setUser(sessionManager.getUser());
    });
    return unsub;
  }, []);

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-primary)] flex flex-col font-sans selection:bg-[var(--accent-muted)] selection:text-[var(--accent-primary)]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 w-full border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 backdrop-blur-md px-6 py-3 transition-colors">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3 cursor-pointer" onClick={onNavigateEditor}>
            <LivingLogo size={24} />
            <span className="text-[15px] font-bold tracking-tight text-[var(--text-primary)]">
              Circuit Builder
            </span>
            <span className="text-[10px] uppercase font-mono tracking-wider px-2 py-0.5 rounded-full bg-[var(--accent-muted)] text-[var(--accent-primary)] font-semibold border border-[var(--accent-primary)]/20">
              V1 Engineering
            </span>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleTheme}
              data-testid="landing-theme-toggle"
              className="w-8 h-8 flex items-center justify-center rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
              aria-label={`Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`}
            >
              {theme === "dark" ? (
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
              ) : (
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>

            {user ? (
              <>
                <button
                  type="button"
                  data-testid="landing-nav-dashboard"
                  onClick={onNavigateDashboard}
                  className="px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors"
                >
                  My Projects
                </button>
                <button
                  type="button"
                  data-testid="landing-nav-editor"
                  onClick={onNavigateEditor}
                  className="px-4 py-1.5 rounded-md text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-contrast)] hover:brightness-110 shadow-sm transition-all"
                >
                  Open Editor
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="landing-nav-signin"
                  onClick={() => onOpenAuthModal("login")}
                  className="px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  data-testid="landing-nav-editor-guest"
                  onClick={onNavigateEditor}
                  className="px-4 py-1.5 rounded-md text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-contrast)] hover:brightness-110 shadow-sm transition-all"
                >
                  Launch Editor
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative px-6 pt-20 pb-16 md:pt-28 md:pb-24 overflow-hidden border-b border-[var(--border-subtle)]">
        {/* Subtle background glow */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[350px] bg-[var(--accent-primary)]/10 blur-[120px] rounded-full pointer-events-none -z-10" />

        <div className="max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] mb-6 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-[var(--status-success)] animate-pulse" />
            <span>Deterministic MNA Solvers · Zero Registration Gate · Instant Web Launch</span>
          </div>

          <h1 className="text-4xl md:text-5xl lg:text-6xl font-extrabold tracking-tight text-[var(--text-primary)] mb-6 leading-[1.15]">
            Interactive Linear Circuit Analysis & Simulation{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[var(--accent-primary)] to-teal-300">
              in Your Browser
            </span>
          </h1>

          <p className="text-base md:text-lg text-[var(--text-secondary)] mb-10 max-w-2xl mx-auto leading-relaxed">
            Design linear passive R, L, C circuits with orthogonal smart wiring, compute operating points with high-precision MNA, and simulate transient waveforms with ngspice cross-verification.
          </p>

          {/* Action CTAs */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              type="button"
              data-testid="landing-start-building"
              onClick={onNavigateEditor}
              className="w-full sm:w-auto px-7 py-3 rounded-lg text-sm font-semibold bg-[var(--accent-primary)] text-[var(--accent-contrast)] hover:brightness-110 shadow-lg shadow-[var(--accent-primary)]/20 transition-all flex items-center justify-center gap-2"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
              <span>Start Building (No Sign-Up Needed)</span>
            </button>

            {user ? (
              <button
                type="button"
                data-testid="landing-my-projects"
                onClick={onNavigateDashboard}
                className="w-full sm:w-auto px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] hover:border-[var(--accent-primary)] transition-all flex items-center justify-center gap-2"
              >
                <svg className="w-4 h-4 text-[var(--text-secondary)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                </svg>
                <span>My Projects ({user.display_name || user.email})</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="landing-auth-button"
                onClick={() => onOpenAuthModal("register")}
                className="w-full sm:w-auto px-6 py-3 rounded-lg text-sm font-semibold bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] hover:border-[var(--accent-primary)] transition-all flex items-center justify-center gap-2"
              >
                <svg className="w-4 h-4 text-[var(--accent-primary)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <line x1="19" y1="8" x2="19" y2="14" />
                  <line x1="22" y1="11" x2="16" y2="11" />
                </svg>
                <span>Create Free Account</span>
              </button>
            )}
          </div>

          <div className="mt-8 flex items-center justify-center gap-6 text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5">
              <svg className="w-3.5 h-3.5 text-[var(--status-success)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              Zero credit card or email required
            </span>
            <span className="flex items-center gap-1.5">
              <svg className="w-3.5 h-3.5 text-[var(--status-success)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              Claim guest circuits anytime
            </span>
          </div>
        </div>
      </section>

      {/* Feature Highlights Grid */}
      <section className="px-6 py-16 max-w-7xl mx-auto w-full">
        <div className="text-center mb-12">
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--text-primary)] mb-3">
            Engineered for Precision & Flow
          </h2>
          <p className="text-sm text-[var(--text-secondary)] max-w-xl mx-auto">
            From intuitive schematic capture to multi-mode mathematical solving and real-time multiplayer editing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {/* Card 1 */}
          <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-all flex flex-col">
            <div className="w-10 h-10 rounded-lg bg-[var(--accent-muted)] text-[var(--accent-primary)] flex items-center justify-center mb-4">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="7" height="7" />
                <rect x="14" y="3" width="7" height="7" />
                <rect x="14" y="14" width="7" height="7" />
                <rect x="3" y="14" width="7" height="7" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-[var(--text-primary)] mb-2">
              Schematic Capture & Smart Wiring
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed flex-1">
              Interactive 20px snap grid with orthogonal wire routing, automatic wire bridges, terminal snapping, and topological node splitting on ground insertion.
            </p>
            <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-muted)]">
              R, L, C, VDC, VAC, IDC, Ground
            </div>
          </div>

          {/* Card 2 */}
          <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-all flex flex-col">
            <div className="w-10 h-10 rounded-lg bg-teal-500/10 text-teal-400 flex items-center justify-center mb-4">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-[var(--text-primary)] mb-2">
              Triple MNA Solver Engine
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed flex-1">
              High-precision Modified Nodal Analysis with scaled partial pivoting. Deterministic DC operating points, AC phasor frequency response, and Backward Euler transient solvers.
            </p>
            <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-muted)]">
              + ngspice Cross-Verification
            </div>
          </div>

          {/* Card 3 */}
          <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-all flex flex-col">
            <div className="w-10 h-10 rounded-lg bg-indigo-500/10 text-indigo-400 flex items-center justify-center mb-4">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-[var(--text-primary)] mb-2">
              Waveform Studio
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed flex-1">
              Multi-trace time-domain oscilloscope and frequency-domain Bode plots with interactive dual cursors, harmonic analysis, zoom/pan navigation, and instant CSV export.
            </p>
            <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-muted)]">
              Interactive Cursors & Export
            </div>
          </div>

          {/* Card 4 */}
          <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-all flex flex-col">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center mb-4">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-[var(--text-primary)] mb-2">
              Real-Time Collaboration
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed flex-1">
              Multi-user live editing with presence awareness, remote cursor tracking, granular owner/editor/viewer RBAC, and CAS revision conflict reconciliation.
            </p>
            <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-muted)]">
              Server-Authoritative Ledger
            </div>
          </div>
        </div>
      </section>

      {/* Engineering Specs Strip */}
      <section className="px-6 py-12 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/40">
        <div className="max-w-7xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
          <div>
            <div className="text-2xl font-bold font-mono text-[var(--text-primary)]">100%</div>
            <div className="text-xs text-[var(--text-secondary)] mt-1">Deterministic Solvers</div>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono text-[var(--text-primary)]">&lt; 1 ms</div>
            <div className="text-xs text-[var(--text-secondary)] mt-1">Local State Sync</div>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono text-[var(--text-primary)]">0 Sec</div>
            <div className="text-xs text-[var(--text-secondary)] mt-1">Sign-Up Required to Build</div>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono text-[var(--text-primary)]">PBKDF2</div>
            <div className="text-xs text-[var(--text-secondary)] mt-1">600K Iteration Hashing</div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-2">
            <LivingLogo size={16} />
            <span className="font-medium text-[var(--text-secondary)]">Circuit Builder V1</span>
            <span>·</span>
            <span>Numerical Circuit Simulation System</span>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onNavigateEditor}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Open Editor
            </button>
            <button
              type="button"
              onClick={onNavigateDashboard}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Project Dashboard
            </button>
            <button
              type="button"
              onClick={() => onOpenAuthModal("login")}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
