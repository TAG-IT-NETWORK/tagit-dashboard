import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Header } from "../header";

// Mock the useCurrentUser hook
const mockUseCurrentUser = vi.fn();
vi.mock("@tagit/auth", () => ({
  useCurrentUser: () => mockUseCurrentUser(),
}));

// Mock the UI components
vi.mock("@tagit/ui", () => ({
  ConnectButton: () => <button data-testid="connect-button">Connect</button>,
  Badge: ({
    children,
    variant,
    className,
  }: {
    children: React.ReactNode;
    variant?: string;
    className?: string;
  }) => (
    <span data-testid="badge" data-variant={variant} className={className}>
      {children}
    </span>
  ),
}));

// Mock ChainSelector to avoid wagmi provider dependency
vi.mock("../chain-selector", () => ({
  ChainSelector: () => <div data-testid="chain-selector" />,
}));

describe("Header", () => {
  beforeEach(() => {
    mockUseCurrentUser.mockReturnValue({
      badges: [],
      isConnected: false,
      isLoading: false,
    });
  });

  it("names the page in the top bar, and says Staff console off the menu (ADMIN-UX-2)", () => {
    render(<Header />);
    // The test setup's pathname is "/", which is no menu entry.
    expect(screen.getByText("Staff console")).toBeInTheDocument();
  });

  it("renders the connect button", () => {
    render(<Header />);
    expect(screen.getByTestId("connect-button")).toBeInTheDocument();
  });

  it("has no notification bell: it did nothing, and its red dot claimed news that did not exist (ADMIN-UX-2)", () => {
    const { container } = render(<Header />);
    expect(
      screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent),
    ).toEqual(["Open menu", "Connect"]);
    expect(container.querySelector(".bg-destructive")).toBeNull();
  });

  it("does not show badges when not connected", () => {
    mockUseCurrentUser.mockReturnValue({
      badges: [{ id: 1, name: "Admin" }],
      isConnected: false,
      isLoading: false,
    });

    render(<Header />);
    expect(screen.queryByTestId("badge")).not.toBeInTheDocument();
  });

  it("does not show badges while loading", () => {
    mockUseCurrentUser.mockReturnValue({
      badges: [{ id: 1, name: "Admin" }],
      isConnected: true,
      isLoading: true,
    });

    render(<Header />);
    expect(screen.queryByTestId("badge")).not.toBeInTheDocument();
  });

  it("shows badges when connected and loaded", () => {
    mockUseCurrentUser.mockReturnValue({
      badges: [
        { id: 1, name: "Admin" },
        { id: 2, name: "Validator" },
      ],
      isConnected: true,
      isLoading: false,
    });

    render(<Header />);
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.getByText("Validator")).toBeInTheDocument();
  });

  it("does not show badges section when badges array is empty", () => {
    mockUseCurrentUser.mockReturnValue({
      badges: [],
      isConnected: true,
      isLoading: false,
    });

    render(<Header />);
    expect(screen.queryByTestId("badge")).not.toBeInTheDocument();
  });

  it("renders badges with secondary variant", () => {
    mockUseCurrentUser.mockReturnValue({
      badges: [{ id: 1, name: "Admin" }],
      isConnected: true,
      isLoading: false,
    });

    render(<Header />);
    const badge = screen.getByTestId("badge");
    expect(badge).toHaveAttribute("data-variant", "secondary");
  });

  it("renders multiple badges correctly", () => {
    mockUseCurrentUser.mockReturnValue({
      badges: [
        { id: 1, name: "Admin" },
        { id: 2, name: "Validator" },
        { id: 3, name: "Council" },
      ],
      isConnected: true,
      isLoading: false,
    });

    render(<Header />);
    const badges = screen.getAllByTestId("badge");
    expect(badges).toHaveLength(3);
  });

  it("applies correct header styling", () => {
    const { container } = render(<Header />);
    const header = container.querySelector("header");
    expect(header).toHaveClass("flex");
    expect(header).toHaveClass("items-center");
    // Pro's top bar (ADMIN-UX-2): stays on screen while the page scrolls.
    expect(header).toHaveClass("sticky");
  });
});
