"use client";

import Link from "next/link";
import { Button } from "@tagit/ui";
import { CheckCircle2, Circle, CircleDashed, HelpCircle } from "lucide-react";

import { NextStep } from "@/components/next-step";
import {
  checklistProgress,
  nextCheck,
  setupComplete,
  unknownRows,
  type CheckRow,
  type CheckState,
} from "@/lib/brand-checklist";
import type { Brand } from "@/lib/brands";

/**
 * A brand's set-up checklist (ADMIN-UX-1), at the top of its card on /brands.
 * The first part still to do is one large button; every row also links to
 * where it is done. Nothing here saves anything: the fields and switches
 * further down the card, the Team page and the Catalog do that, with their
 * own checks and confirm steps.
 */

interface RowAction {
  label: string;
  /** Another page. */
  href?: string;
  /** A field or section further down this card. */
  targetId?: string;
  /** Start creating for this brand (the card's own "Create for this brand"). */
  act?: true;
}

function rowAction(row: CheckRow, brand: Brand, acting: boolean): RowAction | null {
  const field = (name: string) => `brand-${brand.id}-${name}`;
  switch (row.key) {
    case "wallets":
      return { label: "Fill in the wallets", targetId: field("treasury") };
    case "links":
      return { label: "Fill in the after-sale links", targetId: field("domains") };
    case "team":
      return { label: "Open the Team page", href: "/team" };
    case "product":
    case "items":
      if (row.state === "unknown") return null;
      return acting
        ? {
            label: row.key === "product" ? "Open the Catalog" : "Make items in the Catalog",
            href: "/catalog",
          }
        : { label: "Create for this brand", act: true };
    case "logo":
      return { label: "Add the logo", targetId: field("logo") };
    case "card":
      return { label: "Go to Card payments", targetId: `brand-${brand.id}-card` };
  }
}

function goTo(targetId: string) {
  const el = document.getElementById(targetId);
  if (!el) return;
  el.scrollIntoView?.({ behavior: "smooth", block: "center" });
  if (el instanceof HTMLInputElement) el.focus({ preventScroll: true });
}

const ICON: Record<CheckState, { Icon: typeof Circle; className: string; text: string }> = {
  done: { Icon: CheckCircle2, className: "text-emerald-500", text: "Done" },
  todo: { Icon: Circle, className: "text-muted-foreground", text: "To do" },
  unknown: { Icon: HelpCircle, className: "text-muted-foreground", text: "Not known" },
  optional: { Icon: CircleDashed, className: "text-muted-foreground", text: "Optional" },
};

export function BrandChecklist({
  brand,
  rows,
  acting,
  idle,
  onAct,
}: {
  brand: Brand;
  rows: CheckRow[];
  /** Staff are creating for this brand now. */
  acting: boolean;
  /** Nothing else on the page is running. */
  idle: boolean;
  onAct: () => void;
}) {
  const next = nextCheck(rows);
  const progress = checklistProgress(rows);
  const complete = setupComplete(rows);
  const notKnown = unknownRows(rows);

  const run = (action: RowAction) => {
    if (action.targetId) goTo(action.targetId);
    else if (action.act) onAct();
  };

  const nextAction = next ? rowAction(next, brand, acting) : null;

  return (
    <div className="space-y-3" data-brand-checklist={brand.id}>
      {next && nextAction ? (
        <NextStep
          id={`brand-${next.key}`}
          title={`Next for ${brand.name}: ${next.label.toLowerCase()}`}
          detail={next.note}
          action={nextAction.label}
          href={nextAction.href}
          onClick={nextAction.href ? undefined : () => run(nextAction)}
          disabled={nextAction.act ? !idle : false}
        />
      ) : next === null && complete ? (
        <p
          className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm"
          data-brand-ready
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
          {brand.name} is set up.
        </p>
      ) : next === null && notKnown.length > 0 ? (
        // Nothing known is left to do, but some parts could not be read (staff
        // are creating for another brand, or a read failed): never "set up".
        <p
          className="flex items-center gap-2 rounded-lg border border-border px-4 py-3 text-sm text-muted-foreground"
          data-brand-not-known
        >
          <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          Could not be checked from here: {notKnown.map((r) => r.label.toLowerCase()).join(", ")}.
        </p>
      ) : null}

      <details className="group rounded-lg border border-border">
        <summary className="cursor-pointer select-none px-4 py-2 text-sm font-medium">
          Set-up checklist · {progress.done} of {progress.of} done
        </summary>
        <ul className="divide-y divide-border border-t border-border">
          {rows.map((row) => {
            const { Icon, className, text } = ICON[row.state];
            const action = row.state === "done" ? null : rowAction(row, brand, acting);
            return (
              <li
                key={row.key}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm"
                data-check={row.key}
                data-check-state={row.state}
              >
                <Icon className={`h-4 w-4 shrink-0 ${className}`} aria-label={text} />
                <span className="font-medium">{row.label}</span>
                <span className="min-w-0 flex-1 text-xs text-muted-foreground">{row.note}</span>
                {action &&
                  (action.href ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href={action.href}>{action.label}</Link>
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={action.act ? !idle : false}
                      onClick={() => run(action)}
                    >
                      {action.label}
                    </Button>
                  ))}
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}
