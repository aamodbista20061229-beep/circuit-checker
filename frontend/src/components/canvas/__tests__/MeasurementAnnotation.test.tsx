import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MeasurementAnnotation, MeasurementAnnotationItem } from "../MeasurementAnnotation";

describe("MeasurementAnnotation", () => {
  it("renders nothing when items array is empty", () => {
    const { container } = render(
      <MeasurementAnnotation
        id="comp-1"
        position={{ x: 100, y: 100 }}
        items={[]}
        targetType="component"
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders items with correct labels and values", () => {
    const items: MeasurementAnnotationItem[] = [
      { label: "V", value: "5.000 V" },
      { label: "I", value: "10.000 mA" },
    ];
    render(
      <MeasurementAnnotation
        id="comp-1"
        position={{ x: 100, y: 100 }}
        items={items}
        targetType="component"
      />
    );

    const badge = screen.getByTestId("measurement-annotation-comp-1");
    expect(badge).toBeTruthy();
    expect(badge.getAttribute("data-target-type")).toBe("component");
    expect(badge.getAttribute("data-stale")).toBe("false");

    expect(screen.getByText("V:")).toBeTruthy();
    expect(screen.getByText("5.000 V")).toBeTruthy();
    expect(screen.getByText("I:")).toBeTruthy();
    expect(screen.getByText("10.000 mA")).toBeTruthy();
  });

  it("renders stale tag when isStale is true", () => {
    const items: MeasurementAnnotationItem[] = [{ label: "V", value: "5.000 V" }];
    render(
      <MeasurementAnnotation
        id="comp-1"
        position={{ x: 100, y: 100 }}
        items={items}
        isStale={true}
        targetType="component"
      />
    );

    const staleTag = screen.getByTestId("measurement-stale-tag-comp-1");
    expect(staleTag).toBeTruthy();
    expect(screen.getByText("Stale Result")).toBeTruthy();
  });

  it("calls onDismiss when close button is clicked", () => {
    const onDismiss = vi.fn();
    const items: MeasurementAnnotationItem[] = [{ label: "Node", value: "out" }];
    render(
      <MeasurementAnnotation
        id="wire-1"
        position={{ x: 50, y: 50 }}
        items={items}
        onDismiss={onDismiss}
        targetType="wire"
      />
    );

    const closeBtn = screen.getByTestId("measurement-dismiss-wire-1");
    fireEvent.click(closeBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
