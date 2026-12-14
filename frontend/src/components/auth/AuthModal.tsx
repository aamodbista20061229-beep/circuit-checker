import React, { useState } from "react";
import { sessionManager } from "../../auth/sessionManager";
import type { AuthTokenResponse } from "../../auth/types";

export interface AuthModalProps {
  open: boolean;
  initialMode?: "login" | "register";
  onClose: () => void;
  onSuccess: (authResponse: AuthTokenResponse) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = "login",
  onClose,
  onSuccess,
}) => {
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [claimGuestWork, setClaimGuestWork] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!open) return null;

  const guestToken = sessionManager.isGuestSession() ? sessionManager.getStoredToken() : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage("Please enter your email address.");
      return;
    }

    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }

    if (mode === "register" && !displayName.trim()) {
      setErrorMessage("Please enter your display name.");
      return;
    }

    try {
      setIsSubmitting(true);
      let res: AuthTokenResponse;

      if (mode === "register") {
        res = await sessionManager.register({
          email: trimmedEmail,
          password,
          display_name: displayName.trim(),
          guest_session_token: claimGuestWork ? guestToken : null,
        });
      } else {
        res = await sessionManager.login({
          email: trimmedEmail,
          password,
          guest_session_token: claimGuestWork ? guestToken : null,
        });
      }

      onSuccess(res);
      onClose();
    } catch (err: unknown) {
      const msg = (err as Error)?.message || "Authentication failed. Please check your credentials.";
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl border p-6 shadow-2xl relative space-y-5"
        style={{
          backgroundColor: "var(--bg-surface, #ffffff)",
          borderColor: "var(--border-subtle, #e5e7eb)",
          color: "var(--text-primary, #111827)",
        }}
      >
        {/* Close Button */}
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

        {/* Tab Switcher */}
        <div className="flex border-b" style={{ borderColor: "var(--border-subtle, #e5e7eb)" }}>
          <button
            type="button"
            data-testid="auth-tab-login"
            onClick={() => {
              setMode("login");
              setErrorMessage(null);
            }}
            className={`flex-1 pb-3 text-sm font-semibold transition border-b-2 -mb-px ${
              mode === "login"
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            data-testid="auth-tab-register"
            onClick={() => {
              setMode("register");
              setErrorMessage(null);
            }}
            className={`flex-1 pb-3 text-sm font-semibold transition border-b-2 -mb-px ${
              mode === "register"
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Header subtitle */}
        <div>
          <h2 id="auth-modal-title" className="text-base font-bold">
            {mode === "login" ? "Welcome Back to Circuit Checker" : "Create Your Account"}
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            {mode === "login"
              ? "Access your saved circuits and real-time collaboration sessions."
              : "Save circuits permanently, manage projects, and collaborate with your team."}
          </p>
        </div>

        {/* Guest Claiming Notice if guest work exists */}
        {guestToken && (
          <div className="rounded-lg p-3 text-xs bg-blue-50/70 border border-blue-200 text-blue-800 space-y-1.5">
            <div className="flex items-center gap-2 font-medium">
              <svg className="w-4 h-4 text-blue-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>Guest session detected</span>
            </div>
            <label className="flex items-center gap-2 cursor-pointer pt-1 text-[11px]">
              <input
                type="checkbox"
                checked={claimGuestWork}
                onChange={(e) => setClaimGuestWork(e.target.checked)}
                className="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
              />
              <span>Transfer my current guest circuit and projects into this account</span>
            </label>
          </div>
        )}

        {/* Error Alert */}
        {errorMessage && (
          <div className="rounded-lg p-3 text-xs bg-red-50 border border-red-200 text-red-700 flex items-start gap-2">
            <svg className="w-4 h-4 text-red-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span className="flex-1 leading-relaxed">{errorMessage}</span>
          </div>
        )}

        {/* Auth Form */}
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {mode === "register" && (
            <div className="space-y-1">
              <label className="block text-xs font-medium text-gray-700">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Alice Chen"
                maxLength={50}
                required
                className="w-full px-3 py-2 rounded-lg border text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                style={{
                  borderColor: "var(--border-subtle, #e5e7eb)",
                  backgroundColor: "var(--bg-canvas, #f9fafb)",
                }}
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-xs font-medium text-gray-700">Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="engineer@domain.com"
              required
              className="w-full px-3 py-2 rounded-lg border text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              style={{
                borderColor: "var(--border-subtle, #e5e7eb)",
                backgroundColor: "var(--bg-canvas, #f9fafb)",
              }}
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between items-center">
              <label className="block text-xs font-medium text-gray-700">Password</label>
              <span className="text-[10px] text-gray-400">Min. 8 characters</span>
            </div>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                minLength={8}
                className="w-full px-3 py-2 pr-9 rounded-lg border text-xs focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                style={{
                  borderColor: "var(--border-subtle, #e5e7eb)",
                  backgroundColor: "var(--bg-canvas, #f9fafb)",
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-gray-400 hover:text-gray-600"
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                  </svg>
                ) : (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              data-testid="auth-submit-button"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition shadow-xs disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting
                ? "Processing..."
                : mode === "login"
                ? "Sign In"
                : "Create Account & Continue"}
            </button>
          </div>
        </form>

        <div className="text-center pt-2">
          <p className="text-[11px] text-gray-500">
            {mode === "login" ? (
              <>
                Don&apos;t have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setErrorMessage(null);
                  }}
                  className="font-semibold text-blue-600 hover:underline"
                >
                  Create one now
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setErrorMessage(null);
                  }}
                  className="font-semibold text-blue-600 hover:underline"
                >
                  Sign in here
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
};
