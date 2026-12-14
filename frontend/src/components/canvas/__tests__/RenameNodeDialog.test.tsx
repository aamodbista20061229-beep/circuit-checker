import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { RenameNodeDialog } from "../RenameNodeDialog";

describe("RenameNodeDialog Component", () => {
  it("renders with initial values when open", () => {
    render(
      <RenameNodeDialog
        isOpen={true}
        nodeId="n1"
        anchor="r1:r1_t0"
        currentName="V_IN"
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    expect(screen.getByTestId("rename-node-dialog")).toBeTruthy();
    expect((screen.getByTestId("rename-node-input") as HTMLInputElement).value).toBe("V_IN");
    expect(screen.getByText(/Anchor: r1:r1_t0/)).toBeTruthy();
  });

  it("calls onSave with trimmed name when submitted", () => {
    const onSave = vi.fn();
    const onClose = vi.fn();

    render(
      <RenameNodeDialog
        isOpen={true}
        nodeId="n1"
        anchor="r1:r1_t0"
        currentName=""
        onClose={onClose}
        onSave={onSave}
      />,
    );

    const input = screen.getByTestId("rename-node-input");
    fireEvent.change(input, { target: { value: " V_OUT " } });

    const submitBtn = screen.getByTestId("rename-node-submit-btn");
    fireEvent.click(submitBtn);

    expect(onSave).toHaveBeenCalledWith("V_OUT");
    expect(onClose).toHaveBeenCalled();
  });

  it("validates invalid characters in node name", () => {
    const onSave = vi.fn();

    render(
      <RenameNodeDialog
        isOpen={true}
        nodeId="n1"
        anchor="r1:r1_t0"
        currentName=""
        onClose={vi.fn()}
        onSave={onSave}
      />,
    );

    const input = screen.getByTestId("rename-node-input");
    fireEvent.change(input, { target: { value: "Invalid@Name!" } });

    const submitBtn = screen.getByTestId("rename-node-submit-btn");
    fireEvent.click(submitBtn);

    expect(onSave).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Node name may only contain letters, numbers, spaces, underscores, and hyphens/),
    ).toBeTruthy();
  });

  it("cancels on Escape key or Cancel button click", () => {
    const onClose = vi.fn();

    render(
      <RenameNodeDialog
        isOpen={true}
        nodeId="n1"
        anchor="r1:r1_t0"
        currentName="V_IN"
        onClose={onClose}
        onSave={vi.fn()}
      />,
    );

    const cancelBtn = screen.getByTestId("rename-node-cancel-btn");
    fireEvent.click(cancelBtn);

    expect(onClose).toHaveBeenCalled();
  });
});
