import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DotGridBackground } from "../DotGridBackground";

const mockViewport = vi.fn();

vi.mock("@xyflow/react", () => ({
  useViewport: () => mockViewport(),
}));

describe("DotGridBackground", () => {
  it("renders nothing when showGrid is false", () => {
    mockViewport.mockReturnValue({ x: 0, y: 0, zoom: 1.0 });
    const { container } = render(<DotGridBackground showGrid={false} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders both minor and major dot patterns at normal zoom (1.0)", () => {
    mockViewport.mockReturnValue({ x: 10, y: 20, zoom: 1.0 });
    render(<DotGridBackground showGrid={true} />);

    const svg = screen.getByTestId("dot-grid-background");
    expect(svg).toBeDefined();

    const minorRect = screen.getByTestId("minor-dots-rect");
    expect(minorRect).toBeDefined();
    expect(minorRect.getAttribute("fill")).toBe("url(#cb-minor-dots)");

    const majorRect = screen.getByTestId("major-dots-rect");
    expect(majorRect).toBeDefined();
    expect(majorRect.getAttribute("fill")).toBe("url(#cb-major-dots)");
  });

  it("hides minor dots rect at low zoom (<= 0.40) while keeping major dots", () => {
    mockViewport.mockReturnValue({ x: 0, y: 0, zoom: 0.35 });
    render(<DotGridBackground showGrid={true} />);

    expect(screen.queryByTestId("minor-dots-rect")).toBeNull();
    const majorRect = screen.getByTestId("major-dots-rect");
    expect(majorRect).toBeDefined();
    expect(majorRect.getAttribute("fill")).toBe("url(#cb-major-dots)");
  });

  it("fades minor dots rect at intermediate zoom (0.50)", () => {
    mockViewport.mockReturnValue({ x: 0, y: 0, zoom: 0.50 });
    const { container } = render(<DotGridBackground showGrid={true} />);

    const minorRect = screen.getByTestId("minor-dots-rect");
    expect(minorRect).toBeDefined();

    const minorPattern = container.querySelector("#cb-minor-dots circle");
    expect(minorPattern).toBeDefined();
    const opacity = Number.parseFloat(minorPattern?.getAttribute("opacity") ?? "0");
    expect(opacity).toBeGreaterThan(0.2);
    expect(opacity).toBeLessThan(0.4);
  });
});
