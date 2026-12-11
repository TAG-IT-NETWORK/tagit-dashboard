import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { StateBadge, getStateLabel, getStateColor } from "../state-badge";

// Canonical 7-state lifecycle enum:
// 0 None, 1 Minted, 2 Bound, 3 Activated, 4 Claimed, 5 Flagged, 6 Recycled
describe("StateBadge", () => {
  it("renders None state (0) correctly", () => {
    render(<StateBadge state={0} />);
    expect(screen.getByText("None")).toBeInTheDocument();
  });

  it("renders Minted state (1) correctly", () => {
    render(<StateBadge state={1} />);
    expect(screen.getByText("Minted")).toBeInTheDocument();
  });

  it("renders Bound state (2) correctly", () => {
    render(<StateBadge state={2} />);
    expect(screen.getByText("Bound")).toBeInTheDocument();
  });

  it("renders Activated state (3) correctly", () => {
    render(<StateBadge state={3} />);
    expect(screen.getByText("Activated")).toBeInTheDocument();
  });

  it("renders Claimed state (4) correctly", () => {
    render(<StateBadge state={4} />);
    expect(screen.getByText("Claimed")).toBeInTheDocument();
  });

  it("renders Flagged state (5) correctly", () => {
    render(<StateBadge state={5} />);
    expect(screen.getByText("Flagged")).toBeInTheDocument();
  });

  it("renders Recycled state (6) correctly", () => {
    render(<StateBadge state={6} />);
    expect(screen.getByText("Recycled")).toBeInTheDocument();
  });

  it("handles unknown state gracefully", () => {
    render(<StateBadge state={99} />);
    expect(screen.getByText("Unknown (99)")).toBeInTheDocument();
  });

  it("handles negative state gracefully", () => {
    render(<StateBadge state={-1} />);
    expect(screen.getByText("Unknown (-1)")).toBeInTheDocument();
  });

  it("applies custom className", () => {
    const { container } = render(<StateBadge state={0} className="custom-class" />);
    expect(container.firstChild).toHaveClass("custom-class");
  });

  it("applies correct color class for Minted state", () => {
    const { container } = render(<StateBadge state={1} />);
    expect(container.firstChild).toHaveClass("bg-muted");
  });

  it("applies correct color class for Flagged state", () => {
    const { container } = render(<StateBadge state={5} />);
    expect(container.firstChild).toHaveClass("bg-destructive/10");
  });
});

describe("getStateLabel", () => {
  it("returns correct label for each state", () => {
    expect(getStateLabel(0)).toBe("None");
    expect(getStateLabel(1)).toBe("Minted");
    expect(getStateLabel(2)).toBe("Bound");
    expect(getStateLabel(3)).toBe("Activated");
    expect(getStateLabel(4)).toBe("Claimed");
    expect(getStateLabel(5)).toBe("Flagged");
    expect(getStateLabel(6)).toBe("Recycled");
  });

  it("returns Unknown for invalid states", () => {
    expect(getStateLabel(99)).toBe("Unknown (99)");
    expect(getStateLabel(-1)).toBe("Unknown (-1)");
  });
});

describe("getStateColor", () => {
  it("returns the theme colour for each state (ADMIN-UX-2)", () => {
    expect(getStateColor(0)).toBe("hsl(var(--muted-foreground))"); // none - grey
    expect(getStateColor(1)).toBe("hsl(var(--muted-foreground))"); // minted - grey
    expect(getStateColor(2)).toBe("hsl(var(--info))"); // bound - blue
    expect(getStateColor(3)).toBe("hsl(var(--success))"); // activated - green
    expect(getStateColor(4)).toBe("hsl(var(--highlight))"); // claimed - purple
    expect(getStateColor(5)).toBe("hsl(var(--destructive))"); // flagged - red
    expect(getStateColor(6)).toBe("hsl(var(--warning))"); // recycled - orange
  });

  it("returns default gray for unknown states", () => {
    expect(getStateColor(99)).toBe("hsl(var(--muted-foreground))");
  });
});
