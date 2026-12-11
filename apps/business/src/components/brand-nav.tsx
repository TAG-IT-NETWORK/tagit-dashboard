"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  LayoutDashboard,
  Package,
  Plug,
  Receipt,
  Settings,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface BrandSection {
  href: string;
  label: string;
  icon: LucideIcon;
  group: "Workspace" | "Grow" | "Account";
  managersOnly: boolean;
  /** Shown to explain where the product is going; not active for a brand yet. */
  preview: boolean;
}

/** The brand app's sections. A section listed here must be in BRAND_PREFIXES. */
export const BRAND_SECTIONS: readonly BrandSection[] = [
  {
    href: "/home",
    label: "Home",
    icon: LayoutDashboard,
    group: "Workspace",
    managersOnly: false,
    preview: false,
  },
  {
    href: "/products",
    label: "Products",
    icon: Package,
    group: "Workspace",
    managersOnly: false,
    preview: false,
  },
  {
    href: "/sales",
    label: "Sales",
    icon: Receipt,
    group: "Workspace",
    managersOnly: false,
    preview: false,
  },
  {
    href: "/insights",
    label: "Insights",
    icon: BarChart3,
    group: "Workspace",
    managersOnly: false,
    preview: false,
  },
  {
    href: "/agents",
    label: "AI agents",
    icon: Sparkles,
    group: "Grow",
    managersOnly: false,
    preview: true,
  },
  {
    href: "/integrations",
    label: "Integrations",
    icon: Plug,
    group: "Grow",
    managersOnly: false,
    preview: false,
  },
  {
    href: "/team",
    label: "Team",
    icon: Users,
    group: "Account",
    managersOnly: true,
    preview: false,
  },
  {
    href: "/settings",
    label: "Settings",
    icon: Settings,
    group: "Account",
    managersOnly: false,
    preview: false,
  },
];

const GROUPS: BrandSection["group"][] = ["Workspace", "Grow", "Account"];

/** The section a path belongs to, for the page title in the top bar. */
export function sectionFor(pathname: string): BrandSection | null {
  return (
    BRAND_SECTIONS.find(
      (section) => pathname === section.href || pathname.startsWith(`${section.href}/`),
    ) ?? null
  );
}

export function BrandNav({
  manager = false,
  onNavigate,
}: {
  manager?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname() ?? "";
  const current = sectionFor(pathname);
  return (
    <div className="space-y-6">
      {GROUPS.map((group) => {
        const sections = BRAND_SECTIONS.filter(
          (section) => section.group === group && (manager || !section.managersOnly),
        );
        if (sections.length === 0) return null;
        return (
          <div key={group}>
            <p className="px-3 pb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {group}
            </p>
            <ul className="space-y-0.5">
              {sections.map((section) => {
                const active = current?.href === section.href;
                const Icon = section.icon;
                return (
                  <li key={section.href}>
                    <Link
                      href={section.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={`flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${
                        active
                          ? "bg-card font-medium text-foreground shadow-sm ring-1 ring-border"
                          : "text-muted-foreground hover:bg-background/70 hover:text-foreground"
                      }`}
                    >
                      <Icon
                        aria-hidden
                        className={`h-4 w-4 shrink-0 ${active ? "text-brand" : ""}`}
                        strokeWidth={2}
                      />
                      <span className="flex-1 truncate">{section.label}</span>
                      {section.preview ? (
                        <span className="rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-medium text-brand">
                          Preview
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
