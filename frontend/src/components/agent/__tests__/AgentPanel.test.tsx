import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AgentPanel } from "../AgentPanel";
import type { UseAgentResult } from "../../../hooks/useAgent";

describe("AgentPanel", () => {
  const createMockAgent = (overrides?: Partial<UseAgentResult>): UseAgentResult => ({
    isOpen: true,
    setIsOpen: vi.fn(),
    taskId: null,
    status: "idle",
    messages: [],
    events: [],
    previewDiff: null,
    validationFindings: [],
    simulationSummary: null,
    error: null,
    isRetryable: false,
    canResume: false,
    isSubmitting: false,
    startTask: vi.fn(),
    retryTask: vi.fn(),
    cancelTask: vi.fn(),
    applyTask: vi.fn(),
    discardTask: vi.fn(),
    clearHistory: vi.fn(),
    ...overrides,
  });

  it("renders ready state with input and run button", () => {
    const agent = createMockAgent();
    const onClose = vi.fn();

    render(<AgentPanel agent={agent} onClose={onClose} />);

    expect(screen.getByText("Circuit Assistant")).toBeDefined();
    expect(screen.getByText("Ready")).toBeDefined();
    expect(screen.getByPlaceholderText(/Build a voltage divider/i)).toBeDefined();

    const runBtn = screen.getByRole("button", { name: "Run" });
    expect(runBtn).toBeDefined();
  });

  it("submits prompt when run button is clicked", () => {
    const agent = createMockAgent();
    const onClose = vi.fn();

    render(<AgentPanel agent={agent} onClose={onClose} />);

    const textarea = screen.getByPlaceholderText(/Build a voltage divider/i);
    fireEvent.change(textarea, { target: { value: "Build a 10V DC divider with 5V output" } });

    const runBtn = screen.getByRole("button", { name: "Run" });
    fireEvent.click(runBtn);

    expect(agent.startTask).toHaveBeenCalledWith("Build a 10V DC divider with 5V output");
  });

  it("renders running state with stop button", () => {
    const agent = createMockAgent({
      status: "executing",
      taskId: "task-123",
    });
    const onClose = vi.fn();

    render(<AgentPanel agent={agent} onClose={onClose} />);

    expect(screen.getByText("Running")).toBeDefined();
    const stopBtn = screen.getByRole("button", { name: /Stop/i });
    expect(stopBtn).toBeDefined();

    fireEvent.click(stopBtn);
    expect(agent.cancelTask).toHaveBeenCalled();
  });

  it("renders review pending state with approve and discard buttons", () => {
    const agent = createMockAgent({
      status: "review_pending",
      taskId: "task-123",
    });
    const onClose = vi.fn();

    render(<AgentPanel agent={agent} onClose={onClose} />);

    expect(screen.getByText("Review Pending")).toBeDefined();
    expect(screen.getByText("Ghost preview active on canvas")).toBeDefined();

    const applyBtn = screen.getByRole("button", { name: /Apply Changes/i });
    const discardBtn = screen.getByRole("button", { name: /Discard/i });

    expect(applyBtn).toBeDefined();
    expect(discardBtn).toBeDefined();

    fireEvent.click(applyBtn);
    expect(agent.applyTask).toHaveBeenCalled();

    fireEvent.click(discardBtn);
    expect(agent.discardTask).toHaveBeenCalled();
  });

  it("calls onClose when close button is clicked", () => {
    const agent = createMockAgent();
    const onClose = vi.fn();

    render(<AgentPanel agent={agent} onClose={onClose} />);

    const closeBtn = screen.getByTitle("Close Assistant");
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalled();
  });

  it("renders suggested prompt chips and starts task on click", () => {
    const agent = createMockAgent();
    const onClose = vi.fn();

    render(<AgentPanel agent={agent} onClose={onClose} />);

    expect(screen.getByText("How can I help with your circuit?")).toBeDefined();
    const chip = screen.getByText("Build a 10V voltage divider.");
    expect(chip).toBeDefined();

    fireEvent.click(chip);
    expect(agent.startTask).toHaveBeenCalledWith("Build a 10V voltage divider.");
  });

  it("renders conversation messages when present", () => {
    const agent = createMockAgent({
      messages: [
        {
          id: "1",
          sender: "user",
          text: "Explain this circuit.",
          timestamp: Date.now(),
        },
        {
          id: "2",
          sender: "assistant",
          text: "This is a simple RC low pass filter with `R1 = 10kΩ` and `C1 = 100nF`.",
          timestamp: Date.now(),
          status: "completed",
          isReadOnly: true,
        },
      ],
    });
    const onClose = vi.fn();

    render(<AgentPanel agent={agent} onClose={onClose} />);

    expect(screen.getByText("Explain this circuit.")).toBeDefined();
    expect(screen.getByText(/RC low pass filter/i)).toBeDefined();
    expect(screen.getByText("R1 = 10kΩ")).toBeDefined();
  });

  it("renders retry button when task fails with retryable error and resumes on click", () => {
    const agent = createMockAgent({
      status: "failed",
      taskId: "task-123",
      error: "The AI service is temporarily unavailable. Please retry in a moment.",
      isRetryable: true,
      canResume: true,
    });
    const onClose = vi.fn();

    render(<AgentPanel agent={agent} onClose={onClose} />);

    expect(screen.getByText("Execution Notice")).toBeDefined();
    expect(screen.getByText(/temporarily unavailable/i)).toBeDefined();

    const retryBtn = screen.getByRole("button", { name: /Retry/i });
    expect(retryBtn).toBeDefined();

    fireEvent.click(retryBtn);
    expect(agent.retryTask).toHaveBeenCalledTimes(1);
  });
});
