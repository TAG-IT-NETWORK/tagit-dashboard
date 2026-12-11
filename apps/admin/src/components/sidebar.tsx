"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ThemeSwitch, cn } from "@tagit/ui";
import {
  Building2,
  LayoutDashboard,
  Package,
  Users,
  BadgeCheck,
  Shield,
  AlertTriangle,
  Vote,
  Wallet,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  Bot,
  BrainCircuit,
  Megaphone,
  Play,
  X,
  Coins,
  Factory,
  UsersRound,
  BookOpen,
  Nfc,
  ScanLine,
  Cpu,
  Sparkles,
} from "lucide-react";
import { useState } from "react";

import type { LucideIcon } from "lucide-react";

interface NavItem {
  name: string;
  href: string;
  icon: LucideIcon;
  /** Extra "active" rule beyond the href prefix (e.g. the station lives under /catalog). */
  match?: (pathname: string) => boolean;
  /** Hidden for business-scoped (tenant) users — platform operations only. */
  platformOnly?: boolean;
}

interface NavGroup {
  name: string;
  /** Tailwind bg-* class for the group marker when the sidebar is collapsed. */
  dot: string;
  items: NavItem[];
  /** Testing / scratch tools — rendered dimmed. */
  muted?: boolean;
}

/**
 * Sidebar groups. The daily flow comes first, in the order it is done
 * (ADMIN-UX-1): set up the brand, add its product, make items, bind their
 * tags, then look after the items. Governance, AI and testing tools are
 * separated so they stop hiding it.
 */
/**
 * Brand (tenant-scoped) sessions get NO menu: the console is for TAG IT staff
 * and a brand session reaches nothing here but /403 (TAP-T17, lib/rbac.ts).
 */
export function visibleNavGroups<T>(groups: readonly T[], tenant: string | null): T[] {
  return tenant ? [] : [...groups];
}

export const NAV_GROUPS: ReadonlyArray<NavGroup> = [
  {
    name: "Operations",
    dot: "bg-success",
    items: [
      { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      // TAP-T16: brand records and "create for a brand". Platform admins only
      // (the role middleware sends everyone else to /403).
      { name: "Brands", href: "/brands", icon: Building2, platformOnly: true },
      { name: "Catalog", href: "/catalog", icon: BookOpen },
      {
        name: "Binding Station",
        href: "/station",
        icon: Nfc,
        match: (pathname) => pathname.includes("/batch/bind"),
      },
      { name: "Assets", href: "/assets", icon: Package },
      { name: "Verify", href: "/verify", icon: ScanLine },
      { name: "Chip Tools", href: "/chip-tools", icon: Cpu },
      { name: "Assembly Line", href: "/assembly-line", icon: Factory, platformOnly: true },
    ],
  },
  {
    name: "Identity & Access",
    dot: "bg-info",
    items: [
      // META-T32: admin_users roster CRUD. Visible to everyone; the role
      // middleware sends non-admins to /403. First here: a new brand's first
      // user is added on this page.
      { name: "Team", href: "/team", icon: UsersRound },
      { name: "Users", href: "/users", icon: Users, platformOnly: true },
      { name: "Badges", href: "/badges", icon: BadgeCheck, platformOnly: true },
      { name: "Capabilities", href: "/capabilities", icon: Shield, platformOnly: true },
    ],
  },
  {
    name: "Token & Governance",
    dot: "bg-highlight",
    items: [
      { name: "Governance", href: "/governance", icon: Vote, platformOnly: true },
      { name: "Treasury", href: "/treasury", icon: Wallet, platformOnly: true },
      { name: "Tokenomics", href: "/tokenomics", icon: Coins, platformOnly: true },
      { name: "Resolve", href: "/resolve", icon: AlertTriangle, platformOnly: true },
    ],
  },
  {
    name: "AI & Analytics",
    dot: "bg-warning",
    items: [
      { name: "AI Agents", href: "/agents", icon: BrainCircuit, platformOnly: true },
      {
        name: "Agent Catalog",
        href: "/agents/catalog",
        icon: Sparkles,
        match: (p) => p.startsWith("/agents/catalog"),
      },
      { name: "BD Agent", href: "/adagent", icon: Bot, platformOnly: true },
      { name: "Influencer", href: "/influencer", icon: Megaphone, platformOnly: true },
      { name: "Demo", href: "/demo", icon: Play, platformOnly: true },
    ],
  },
  {
    name: "Testing",
    dot: "bg-muted-foreground",
    muted: true,
    items: [
      { name: "Lifecycle Console", href: "/test/console", icon: FlaskConical, platformOnly: true },
    ],
  },
];

function isItemActive(item: NavItem, pathname: string): boolean {
  if (pathname === item.href || pathname.startsWith(`${item.href}/`)) return true;
  return item.match ? item.match(pathname) : false;
}

/**
 * The menu entry for a page, for the top bar's title (ADMIN-UX-2). The most
 * specific match wins (/agents/catalog is "Agent Catalog", not "AI Agents").
 */
export function navItemFor(pathname: string): { name: string } | null {
  let best: NavItem | null = null;
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (isItemActive(item, pathname) && (!best || item.href.length > best.href.length)) {
        best = item;
      }
    }
  }
  return best ? { name: best.name } : null;
}

interface SidebarProps {
  /** Business id of a tenant-scoped session; null/undefined = platform user (full menu). */
  tenant?: string | null;
  /** Controls whether the drawer is open on mobile (below md breakpoint). */
  mobileOpen?: boolean;
  /** Called when the mobile drawer should close (backdrop click or close button). */
  onMobileClose?: () => void;
}

export function Sidebar({ tenant = null, mobileOpen = false, onMobileClose }: SidebarProps) {
  const groups = visibleNavGroups(NAV_GROUPS, tenant);
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  // Shared nav content so we can reuse it in both the desktop sidebar and the
  // mobile drawer without duplicating markup.
  function NavContent({ isDrawer = false }: { isDrawer?: boolean }) {
    return (
      <>
        {/* Logo (pro's sidebar header, ADMIN-UX-2) */}
        <div className="flex h-16 flex-shrink-0 items-center px-4 pt-1">
          {(!collapsed || isDrawer) && (
            <Link
              href="/dashboard"
              className="flex min-w-0 items-center gap-3 px-1"
              onClick={isDrawer ? onMobileClose : undefined}
            >
              <Image
                src="/tagit_logo.png"
                alt=""
                width={32}
                height={32}
                className="shrink-0 dark:invert"
              />
              <span className="min-w-0">
                <span className="block truncate font-semibold tracking-tight">TAG IT</span>
                <span className="block text-xs text-muted-foreground">Staff console</span>
              </span>
            </Link>
          )}
          {collapsed && !isDrawer && (
            <Link href="/dashboard" className="mx-auto">
              <Image
                src="/tagit_logo.png"
                alt="TAG IT staff console"
                width={32}
                height={32}
                className="dark:invert"
              />
            </Link>
          )}
          {/* Close button — drawer only */}
          {isDrawer && (
            <button
              onClick={onMobileClose}
              className="ml-auto p-1 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation — grouped by workflow, in pro's menu style (ADMIN-UX-2) */}
        <nav aria-label="Sections" className="flex-1 overflow-y-auto px-3 py-3">
          {groups.map((group, gi) => {
            const groupActive = group.items.some((item) => isItemActive(item, pathname));
            return (
              <div key={group.name} className={cn(gi > 0 && "mt-6", group.muted && "opacity-70")}>
                {!collapsed || isDrawer ? (
                  <p className="px-3 pb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    {group.name}
                  </p>
                ) : (
                  <div className="mx-3 mb-2 flex items-center justify-center" title={group.name}>
                    <span
                      className={cn(
                        "h-1.5 w-6 rounded-full",
                        groupActive ? group.dot : "bg-border",
                      )}
                      aria-hidden="true"
                    />
                  </div>
                )}
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const isActive = isItemActive(item, pathname);
                    return (
                      <Link
                        key={item.name}
                        href={item.href}
                        onClick={isDrawer ? onMobileClose : undefined}
                        aria-current={isActive ? "page" : undefined}
                        className={cn(
                          "flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors",
                          isActive
                            ? "bg-card font-medium text-foreground shadow-sm ring-1 ring-border"
                            : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
                          collapsed && !isDrawer && "justify-center",
                        )}
                        title={collapsed && !isDrawer ? item.name : undefined}
                      >
                        <item.icon
                          aria-hidden="true"
                          className={cn("h-4 w-4 flex-shrink-0", isActive && "text-brand")}
                        />
                        {(!collapsed || isDrawer) && <span className="truncate">{item.name}</span>}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Theme (Light / Dark / System), ADMIN-UX-2 */}
        {(!collapsed || isDrawer) && (
          <div className="flex flex-shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-3">
            <span className="text-xs text-muted-foreground">Theme</span>
            <ThemeSwitch />
          </div>
        )}

        {/* Collapse Toggle — desktop only */}
        {!isDrawer && (
          <div className="p-2 border-t border-border flex-shrink-0">
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="flex items-center justify-center w-full p-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              title={collapsed ? "Expand" : "Collapse"}
            >
              {collapsed ? (
                <ChevronRight className="h-5 w-5" />
              ) : (
                <>
                  <ChevronLeft className="h-5 w-5 mr-2" />
                  <span className="text-sm">Collapse</span>
                </>
              )}
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {/* ── Desktop sidebar (md and above) ─────────────────────────────── */}
      <aside
        className={cn(
          "hidden md:flex flex-col h-screen bg-sidebar border-r border-border transition-all duration-300 flex-shrink-0",
          collapsed ? "w-16" : "w-64",
        )}
      >
        <NavContent />
      </aside>

      {/* ── Mobile drawer (below md) ────────────────────────────────────── */}
      {/* Backdrop */}
      <div
        className={cn(
          "fixed inset-0 z-40 bg-black/60 transition-opacity duration-300 md:hidden",
          mobileOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none",
        )}
        aria-hidden="true"
        onClick={onMobileClose}
      />

      {/* Drawer panel */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex flex-col w-72 bg-sidebar border-r border-border shadow-xl transition-transform duration-300 md:hidden",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <NavContent isDrawer />
      </aside>
    </>
  );
}
