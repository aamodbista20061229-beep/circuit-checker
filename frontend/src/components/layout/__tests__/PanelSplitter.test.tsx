import { beforeAll, describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PanelSplitter } from "../PanelSplitter";

beforeAll(() => {
  if (!window.PointerEvent) {
    class MockPointerEvent extends MouseEvent {
      pointerId: number;
      constructor(type: string, props: any = {}) {
        super(type, props);
        this.pointerId = props.pointerId ?? 0;
      }
    }
    window.PointerEvent = MockPointerEvent as any;
  }
});

describe("PanelSplitter", () => {
  beforeEach(() => {
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
  });

  it("renders with proper accessibility separator attributes", () => {
    render(
      <PanelSplitter
        width={280}
        minWidth={240}
        maxWidth={420}
        onResize={vi.fn()}
      />
    );

    const splitter = screen.getByRole("separator");
    expect(splitter).toBeDefined();
    expect(splitter.getAttribute("aria-orientation")).toBe("vertical");
    expect(splitter.getAttribute("aria-valuenow")).toBe("280");
    expect(splitter.getAttribute("aria-valuemin")).toBe("240");
    expect(splitter.getAttribute("aria-valuemax")).toBe("420");
    expect(splitter.getAttribute("aria-controls")).toBe("workspace-sidebar");
    expect(splitter.getAttribute("tabindex")).toBe("0");
  });

  it("handles keyboard navigation with arrow keys and clamps correctly", () => {
    const onResize = vi.fn();
    render(
      <PanelSplitter
        width={280}
        minWidth={240}
        maxWidth={420}
        onResize={onResize}
      />
    );

    const splitter = screen.getByRole("separator");

    // ArrowRight -> +10
    fireEvent.keyDown(splitter, { key: "ArrowRight" });
    expect(onResize).toHaveBeenCalledWith(290);

    // Shift + ArrowRight -> +20
    fireEvent.keyDown(splitter, { key: "ArrowRight", shiftKey: true });
    expect(onResize).toHaveBeenCalledWith(300);

    // ArrowLeft -> -10
    fireEvent.keyDown(splitter, { key: "ArrowLeft" });
    expect(onResize).toHaveBeenCalledWith(270);

    // Shift + ArrowLeft -> -20
    fireEvent.keyDown(splitter, { key: "ArrowLeft", shiftKey: true });
    expect(onResize).toHaveBeenCalledWith(260);

    // Home -> minWidth (240)
    fireEvent.keyDown(splitter, { key: "Home" });
    expect(onResize).toHaveBeenCalledWith(240);

    // End -> maxWidth (420)
    fireEvent.keyDown(splitter, { key: "End" });
    expect(onResize).toHaveBeenCalledWith(420);
  });

  it("clamps keyboard navigation at minWidth and maxWidth boundaries", () => {
    const onResize = vi.fn();
    const { rerender } = render(
      <PanelSplitter
        width={245}
        minWidth={240}
        maxWidth={420}
        onResize={onResize}
      />
    );

    const splitter = screen.getByRole("separator");

    // Decrement beyond minWidth
    fireEvent.keyDown(splitter, { key: "ArrowLeft" });
    expect(onResize).toHaveBeenCalledWith(240);

    // Rerender at maxWidth
    rerender(
      <PanelSplitter
        width={415}
        minWidth={240}
        maxWidth={420}
        onResize={onResize}
      />
    );

    // Increment beyond maxWidth
    fireEvent.keyDown(splitter, { key: "ArrowRight" });
    expect(onResize).toHaveBeenCalledWith(420);
  });

  it("handles pointer drag lifecycle with pointer capture and clamping", () => {
    const onResize = vi.fn();
    render(
      <PanelSplitter
        width={280}
        minWidth={240}
        maxWidth={420}
        onResize={onResize}
      />
    );

    const splitter = screen.getByRole("separator");

    // Pointer down starts drag
    fireEvent.pointerDown(splitter, {
      button: 0,
      clientX: 280,
      pointerId: 1,
    });
    expect(splitter.setPointerCapture).toHaveBeenCalledWith(1);

    // Pointer move delta +50px -> 330px
    fireEvent.pointerMove(splitter, {
      clientX: 330,
      pointerId: 1,
    });
    expect(onResize).toHaveBeenCalledWith(330);

    // Pointer move exceeding maxWidth 420px -> clamped to 420
    fireEvent.pointerMove(splitter, {
      clientX: 500,
      pointerId: 1,
    });
    expect(onResize).toHaveBeenCalledWith(420);

    // Pointer move below minWidth 240px -> clamped to 240
    fireEvent.pointerMove(splitter, {
      clientX: 100,
      pointerId: 1,
    });
    expect(onResize).toHaveBeenCalledWith(240);

    // Pointer up releases capture
    fireEvent.pointerUp(splitter, {
      pointerId: 1,
    });
    expect(splitter.releasePointerCapture).toHaveBeenCalledWith(1);
  });
});
