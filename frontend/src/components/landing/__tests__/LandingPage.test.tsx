import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { LandingPage } from "../LandingPage";
import { sessionManager } from "../../../auth/sessionManager";
import { ThemeProvider } from "../../../context/ThemeContext";

describe("LandingPage", () => {
  const mockNavigateEditor = vi.fn();
  const mockNavigateDashboard = vi.fn();
  const mockOpenAuthModal = vi.fn();

  beforeEach(() => {
    vi.restoreAllMocks();
    mockNavigateEditor.mockClear();
    mockNavigateDashboard.mockClear();
    mockOpenAuthModal.mockClear();
  });

  const renderComponent = () =>
    render(
      <ThemeProvider>
        <LandingPage
          onNavigateEditor={mockNavigateEditor}
          onNavigateDashboard={mockNavigateDashboard}
          onOpenAuthModal={mockOpenAuthModal}
        />
      </ThemeProvider>
    );

  it("renders branding, headline, features, and specs", async () => {
    vi.spyOn(sessionManager, "getUser").mockReturnValue(null);

    await act(async () => {
      renderComponent();
    });

    expect(screen.getByText("Circuit Builder")).toBeDefined();
    expect(
      screen.getByText(/Interactive Linear Circuit Analysis & Simulation/i)
    ).toBeDefined();
    expect(screen.getByText("Schematic Capture & Smart Wiring")).toBeDefined();
    expect(screen.getByText("Triple MNA Solver Engine")).toBeDefined();
    expect(screen.getByText("Waveform Studio")).toBeDefined();
    expect(screen.getByText("Real-Time Collaboration")).toBeDefined();
    expect(screen.getByText("100%")).toBeDefined();
    expect(screen.getByText("Deterministic Solvers")).toBeDefined();
  });

  it("triggers editor launch when clicking Start Building", async () => {
    vi.spyOn(sessionManager, "getUser").mockReturnValue(null);

    await act(async () => {
      renderComponent();
    });

    const startBtn = screen.getByTestId("landing-start-building");
    fireEvent.click(startBtn);

    expect(mockNavigateEditor).toHaveBeenCalledTimes(1);
  });

  it("triggers auth modal with login when clicking Sign In", async () => {
    vi.spyOn(sessionManager, "getUser").mockReturnValue(null);

    await act(async () => {
      renderComponent();
    });

    const signInBtn = screen.getByTestId("landing-nav-signin");
    fireEvent.click(signInBtn);

    expect(mockOpenAuthModal).toHaveBeenCalledWith("login");
  });

  it("triggers auth modal with register when clicking Create Free Account", async () => {
    vi.spyOn(sessionManager, "getUser").mockReturnValue(null);

    await act(async () => {
      renderComponent();
    });

    const createAccountBtn = screen.getByTestId("landing-auth-button");
    fireEvent.click(createAccountBtn);

    expect(mockOpenAuthModal).toHaveBeenCalledWith("register");
  });

  it("shows My Projects button when authenticated and navigates to dashboard", async () => {
    vi.spyOn(sessionManager, "getUser").mockReturnValue({
      id: "usr_123",
      email: "engineer@circuit.io",
      display_name: "Engineer Alice",
      created_at: "2026-01-01",
    });

    await act(async () => {
      renderComponent();
    });

    expect(screen.getByTestId("landing-my-projects")).toBeDefined();
    expect(screen.getByText("My Projects (Engineer Alice)")).toBeDefined();

    fireEvent.click(screen.getByTestId("landing-my-projects"));
    expect(mockNavigateDashboard).toHaveBeenCalledTimes(1);
  });
});
