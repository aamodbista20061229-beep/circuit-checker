import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { AuthModal } from "../AuthModal";
import { sessionManager } from "../../../auth/sessionManager";

describe("AuthModal", () => {
  const mockClose = vi.fn();
  const mockSuccess = vi.fn();

  beforeEach(() => {
    vi.restoreAllMocks();
    mockClose.mockClear();
    mockSuccess.mockClear();
  });

  it("does not render when closed", () => {
    const { container } = render(
      <AuthModal
        open={false}
        onClose={mockClose}
        onSuccess={mockSuccess}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders in login mode by default", () => {
    render(
      <AuthModal
        open={true}
        initialMode="login"
        onClose={mockClose}
        onSuccess={mockSuccess}
      />
    );

    expect(screen.getByRole("dialog")).toBeDefined();
    expect(screen.getByPlaceholderText("engineer@domain.com")).toBeDefined();
    expect(screen.getByPlaceholderText("••••••••")).toBeDefined();
    expect(screen.getByTestId("auth-submit-button")).toBeDefined();
    expect(screen.getByTestId("auth-submit-button").textContent).toContain("Sign In");
    expect(screen.queryByPlaceholderText("e.g. Alice Chen")).toBeNull();
  });

  it("switches to register mode and validates inputs", async () => {
    render(
      <AuthModal
        open={true}
        initialMode="login"
        onClose={mockClose}
        onSuccess={mockSuccess}
      />
    );

    // Switch to Register tab
    const registerTab = screen.getByTestId("auth-tab-register");
    fireEvent.click(registerTab);

    expect(screen.getByPlaceholderText("e.g. Alice Chen")).toBeDefined();

    // Submit empty form
    const submitBtn = screen.getByTestId("auth-submit-button");
    fireEvent.click(submitBtn);
    expect(screen.getByText(/Please enter your email address/i)).toBeDefined();

    // Enter email
    const emailInput = screen.getByPlaceholderText("engineer@domain.com");
    fireEvent.change(emailInput, { target: { value: "alice@test.com" } });

    // Submit with short password
    const passwordInput = screen.getByPlaceholderText("••••••••");
    fireEvent.change(passwordInput, { target: { value: "123" } });
    fireEvent.click(submitBtn);
    expect(screen.getByText(/Password must be at least 8 characters/i)).toBeDefined();
  });

  it("successfully logs in and calls onSuccess", async () => {
    const mockAuthResponse = {
      token: "tok_user_123",
      session_id: "sess_123",
      display_name: "Alice",
      expires_at: "2026-12-31T23:59:59Z",
      user: {
        id: "usr_123",
        email: "alice@test.com",
        display_name: "Alice",
        created_at: "2026-01-01T00:00:00Z",
      },
      claimed_projects_count: 0,
    };

    vi.spyOn(sessionManager, "login").mockResolvedValue(mockAuthResponse);
    vi.spyOn(sessionManager, "isGuestSession").mockReturnValue(false);

    render(
      <AuthModal
        open={true}
        initialMode="login"
        onClose={mockClose}
        onSuccess={mockSuccess}
      />
    );

    fireEvent.change(screen.getByPlaceholderText("engineer@domain.com"), {
      target: { value: "alice@test.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "correctpassword" },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("auth-submit-button"));
    });

    expect(sessionManager.login).toHaveBeenCalledWith({
      email: "alice@test.com",
      password: "correctpassword",
      guest_session_token: null,
    });
    expect(mockSuccess).toHaveBeenCalledWith(mockAuthResponse);
  });

  it("successfully registers and includes guest token if claiming requested", async () => {
    const mockAuthResponse = {
      token: "tok_user_456",
      session_id: "sess_456",
      display_name: "Bob Builder",
      expires_at: "2026-12-31T23:59:59Z",
      user: {
        id: "usr_456",
        email: "bob@test.com",
        display_name: "Bob Builder",
        created_at: "2026-01-01T00:00:00Z",
      },
      claimed_projects_count: 2,
    };

    vi.spyOn(sessionManager, "register").mockResolvedValue(mockAuthResponse);
    vi.spyOn(sessionManager, "isGuestSession").mockReturnValue(true);
    vi.spyOn(sessionManager, "getStoredToken").mockReturnValue("guest_tok_abc");

    render(
      <AuthModal
        open={true}
        initialMode="register"
        onClose={mockClose}
        onSuccess={mockSuccess}
      />
    );

    fireEvent.change(screen.getByPlaceholderText("e.g. Alice Chen"), {
      target: { value: "Bob Builder" },
    });
    fireEvent.change(screen.getByPlaceholderText("engineer@domain.com"), {
      target: { value: "bob@test.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: { value: "securepassword123" },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("auth-submit-button"));
    });

    expect(sessionManager.register).toHaveBeenCalledWith({
      email: "bob@test.com",
      password: "securepassword123",
      display_name: "Bob Builder",
      guest_session_token: "guest_tok_abc",
    });
    expect(mockSuccess).toHaveBeenCalledWith(mockAuthResponse);
  });
});
