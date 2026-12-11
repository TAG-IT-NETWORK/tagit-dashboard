import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, within, type BoundFunctions, type queries } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Sidebar, visibleNavGroups, NAV_GROUPS } from "../sidebar";

// Mock next/navigation
const mockPathname = vi.fn().mockReturnValue("/dashboard");
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
}));

// Mock next/link
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    className,
    title,
    "aria-current": ariaCurrent,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
    title?: string;
    "aria-current"?: "page";
  }) => (
    <a href={href} className={className} title={title} aria-current={ariaCurrent}>
      {children}
    </a>
  ),
}));

// Mock next/image
vi.mock("next/image", () => ({
  default: ({ alt, ...props }: { alt: string; [key: string]: unknown }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} {...props} />
  ),
}));

// The Sidebar renders its nav twice — once for the desktop <aside> and once for
// the mobile drawer <aside> — so every label appears twice in the DOM. Scope all
// queries to the desktop sidebar (the first <aside>) to keep lookups unambiguous.
function renderDesktop(): {
  ui: BoundFunctions<typeof queries>;
  user: ReturnType<typeof userEvent.setup>;
} {
  const user = userEvent.setup();
  const { container } = render(<Sidebar />);
  const desktop = container.querySelector("aside");
  if (!desktop) throw new Error("desktop <aside> not found");
  return { ui: within(desktop as HTMLElement), user };
}

// Full desktop navigation as currently defined in sidebar.tsx
const NAV_ITEMS = [
  "Dashboard",
  "Binding Station",
  "Verify",
  "Chip Tools",
  "Catalog",
  "Assets",
  "Assembly Line",
  "Users",
  "Badges",
  "Capabilities",
  "Resolve",
  "Governance",
  "Treasury",
  "Tokenomics",
  "AI Agents",
  "Agent Catalog",
  "BD Agent",
  "Influencer",
  "Demo",
  "Team",
];

describe("Sidebar", () => {
  beforeEach(() => {
    mockPathname.mockReturnValue("/dashboard");
  });

  it("renders the sidebar with navigation items", () => {
    const { ui } = renderDesktop();
    for (const item of [
      "Dashboard",
      "Assets",
      "Users",
      "Badges",
      "Capabilities",
      "Resolve",
      "Governance",
      "Treasury",
    ]) {
      expect(ui.getByText(item)).toBeInTheDocument();
    }
  });

  it("renders the TAG IT logo and 'Staff console' (ADMIN-UX-2)", () => {
    const { ui } = renderDesktop();
    expect(ui.getByText("Staff console")).toBeInTheDocument();
    // The name sits beside the logo, so the image itself is decorative.
    expect(ui.getByText("TAG IT")).toBeInTheDocument();
  });

  it("renders navigation links with correct hrefs", () => {
    const { ui } = renderDesktop();
    expect(ui.getByText("Dashboard").closest("a")).toHaveAttribute("href", "/dashboard");
    expect(ui.getByText("Assets").closest("a")).toHaveAttribute("href", "/assets");
    expect(ui.getByText("Assembly Line").closest("a")).toHaveAttribute("href", "/assembly-line");
    expect(ui.getByText("Verify").closest("a")).toHaveAttribute("href", "/verify");
    expect(ui.getByText("Users").closest("a")).toHaveAttribute("href", "/users");
    expect(ui.getByText("Governance").closest("a")).toHaveAttribute("href", "/governance");
    expect(ui.getByText("AI Agents").closest("a")).toHaveAttribute("href", "/agents");
  });

  it("highlights active navigation item based on pathname", () => {
    mockPathname.mockReturnValue("/assets");
    const { ui } = renderDesktop();
    const assetsLink = ui.getByText("Assets").closest("a");
    expect(assetsLink).toHaveAttribute("aria-current", "page");
  });

  it("highlights parent route when on child route", () => {
    mockPathname.mockReturnValue("/assets/123");
    const { ui } = renderDesktop();
    const assetsLink = ui.getByText("Assets").closest("a");
    expect(assetsLink).toHaveAttribute("aria-current", "page");
  });

  it("shows collapse button", () => {
    const { ui } = renderDesktop();
    expect(ui.getByText("Collapse")).toBeInTheDocument();
  });

  it("collapses sidebar when collapse button is clicked", async () => {
    const { ui, user } = renderDesktop();
    await user.click(ui.getByTitle("Collapse"));
    // After collapse, the desktop "Staff console" text is hidden...
    expect(ui.queryByText("Staff console")).not.toBeInTheDocument();
    // ...but the logo image remains, and then carries the name.
    expect(ui.getByAltText("TAG IT staff console")).toBeInTheDocument();
  });

  it("expands sidebar when expand button is clicked", async () => {
    const { ui, user } = renderDesktop();
    await user.click(ui.getByTitle("Collapse"));
    await user.click(ui.getByTitle("Expand"));
    expect(ui.getByText("Staff console")).toBeInTheDocument();
    expect(ui.getByText("Dashboard")).toBeInTheDocument();
  });

  it("shows tooltips on collapsed nav items", async () => {
    const { ui, user } = renderDesktop();
    await user.click(ui.getByTitle("Collapse"));
    // Collapsed nav links expose a title attribute for tooltips.
    expect(ui.getByTitle("Dashboard")).toBeInTheDocument();
  });

  it("renders all navigation items", () => {
    const { ui } = renderDesktop();
    for (const item of NAV_ITEMS) {
      expect(ui.getByText(item)).toBeInTheDocument();
    }
  });

  it("groups the navigation by workflow with section headers", () => {
    const { ui } = renderDesktop();
    for (const group of [
      "Operations",
      "Identity & Access",
      "Token & Governance",
      "AI & Analytics",
      "Testing",
    ]) {
      expect(ui.getByText(group)).toBeInTheDocument();
    }
  });

  it("exposes the Binding Station as a first-class entry and highlights it while binding", () => {
    mockPathname.mockReturnValue("/catalog/tpl_1/batch/bind");
    const { ui } = renderDesktop();
    const station = ui.getByText("Binding Station").closest("a");
    expect(station).toHaveAttribute("href", "/station");
    expect(station).toHaveAttribute("aria-current", "page");
    // The parent Catalog entry is also active on that path — both are true.
    expect(ui.getByText("Catalog").closest("a")).toHaveAttribute("aria-current", "page");
  });

  it("applies correct styling to inactive items", () => {
    mockPathname.mockReturnValue("/dashboard");
    const { ui } = renderDesktop();
    const assetsLink = ui.getByText("Assets").closest("a");
    expect(assetsLink).toHaveClass("text-muted-foreground");
    expect(assetsLink).not.toHaveAttribute("aria-current");
  });
});

describe("visibleNavGroups (staff-only console)", () => {
  it("keeps the full menu for staff and shows a brand session no menu at all", () => {
    const all = visibleNavGroups(NAV_GROUPS, null);
    expect(all.map((g) => g.name)).toEqual(NAV_GROUPS.map((g) => g.name));
    expect(visibleNavGroups(NAV_GROUPS, "biz-acme")).toEqual([]);
  });

  it("lists the daily flow first, in the order it is done (ADMIN-UX-1)", () => {
    const { ui } = renderDesktop();
    const names = ui.getAllByRole("link").map((a) => a.textContent?.trim() ?? "");
    const at = (name: string) => names.indexOf(name);
    const flow = ["Dashboard", "Brands", "Catalog", "Binding Station", "Assets"];
    for (const name of flow) expect(at(name)).toBeGreaterThanOrEqual(0);
    expect(flow.map(at)).toEqual([...flow.map(at)].sort((a, b) => a - b));
    // A new brand's first user is added on Team, so it leads its group.
    expect(at("Team")).toBeLessThan(at("Users"));
  });
});
