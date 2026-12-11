"use client";

import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Menu, Search, X } from "lucide-react";
import { ThemeSwitch } from "@tagit/ui";

import { AssistantPanel } from "@/components/assistant-panel";
import { BrandNav, sectionFor } from "@/components/brand-nav";
import { SignOutButton } from "@/components/sign-out-button";

export interface ShellBrand {
  name: string;
  initials: string;
  logoUrl: string | null;
  email: string;
  roleWords: string;
  manager: boolean;
}

function BrandMark({ brand, size = 36 }: { brand: ShellBrand; size?: number }) {
  return brand.logoUrl ? (
    // A brand's own logo, from an https address checked in lib/brand-view.ts.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={brand.logoUrl}
      alt=""
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      className="shrink-0 rounded-lg bg-plate object-contain ring-1 ring-border"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground"
      style={{ width: size, height: size }}
    >
      {brand.initials}
    </span>
  );
}

function SidebarBody({ brand, onNavigate }: { brand: ShellBrand; onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <a href="/home" className="flex items-center gap-3 px-5 pb-6 pt-5" onClick={onNavigate}>
        <BrandMark brand={brand} />
        <span className="min-w-0">
          <span className="block truncate font-semibold tracking-tight">{brand.name}</span>
          <span className="block text-xs text-muted-foreground">Brand workspace</span>
        </span>
      </a>
      <nav aria-label="Sections" className="flex-1 overflow-y-auto px-3">
        <BrandNav manager={brand.manager} onNavigate={onNavigate} />
      </nav>
      <div className="m-3 rounded-xl bg-card p-3 ring-1 ring-border">
        <p className="truncate text-sm font-medium">{brand.email}</p>
        <p className="text-xs text-muted-foreground">{brand.roleWords}</p>
        <div className="mt-2 -ml-2">
          <SignOutButton />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 px-5 pb-4">
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Image src="/tagit_logo.png" alt="" width={14} height={14} className="dark:invert" />
          TAG IT Network
        </p>
        {/* Light / Dark / System (ADMIN-UX-2) */}
        <ThemeSwitch />
      </div>
    </div>
  );
}

/** Search box in the top bar: looks up products by name on the Products page. */
function TopSearch() {
  const router = useRouter();
  const [term, setTerm] = useState("");
  return (
    <form
      role="search"
      className="relative hidden w-full max-w-sm md:block"
      onSubmit={(event) => {
        event.preventDefault();
        const q = term.trim();
        router.push(q ? `/products?q=${encodeURIComponent(q)}` : "/products");
      }}
    >
      <Search
        aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
      />
      <label htmlFor="top-search" className="sr-only">
        Search products
      </label>
      <input
        id="top-search"
        value={term}
        onChange={(event) => setTerm(event.target.value)}
        placeholder="Search products"
        maxLength={80}
        className="h-9 w-full rounded-lg border bg-card pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-brand/30"
      />
    </form>
  );
}

/**
 * The frame of every brand page: a sidebar on wide screens, a drawer on phones,
 * and a top bar with the page title. Who may see what is decided on the
 * server; this only lays it out.
 */
export function AppShell({
  brand,
  assistant = null,
  actions,
  children,
}: {
  brand: ShellBrand;
  /** Ask TAG IT, when the server has it switched on; null hides it. */
  assistant?: { confirm: boolean; available: boolean } | null;
  /** Extra controls on the right of the top bar (server-rendered). */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const section = sectionFor(pathname);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="min-h-screen bg-sidebar">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r bg-sidebar lg:block">
        <SidebarBody brand={brand} />
      </aside>

      {open ? (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-black/30"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-72 bg-sidebar shadow-xl">
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setOpen(false)}
              className="absolute right-3 top-4 rounded-md p-2 text-muted-foreground hover:bg-card"
            >
              <X className="h-4 w-4" />
            </button>
            <SidebarBody brand={brand} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur sm:px-6 lg:px-8">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setOpen(true)}
            className="-ml-1 rounded-md p-2 text-muted-foreground hover:bg-muted lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <p className="min-w-0 flex-1 truncate font-semibold tracking-tight">
            {section?.label ?? brand.name}
          </p>
          <TopSearch />
          {assistant ? (
            <AssistantPanel
              manager={brand.manager}
              confirm={assistant.confirm}
              available={assistant.available}
            />
          ) : null}
          {actions}
        </header>
        <main className="min-h-[calc(100vh-4rem)] bg-card">
          <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
