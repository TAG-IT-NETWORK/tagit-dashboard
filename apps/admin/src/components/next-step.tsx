"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@tagit/ui";
import { ArrowRight } from "lucide-react";

/**
 * The one "what to do next" box used at the end of every step of the staff
 * flows (ADMIN-UX-1): brand set-up, publish, make items, bind, activate.
 * It is always a large primary button, never a text link, so the next step
 * cannot be missed on a busy screen.
 *
 * It only moves the user on: `href` opens a page, `onClick` runs an action the
 * screen already has (with the same confirm step it always had).
 */
export interface NextStepProps {
  /** Short, e.g. "Next: attach a tag to each item". */
  title: string;
  /** One line on why or what happens there. */
  detail?: ReactNode;
  /** Button text. */
  action: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  /** Stable hook for tests and browser walks. */
  id?: string;
}

export function NextStep({ title, detail, action, href, onClick, disabled, id }: NextStepProps) {
  const label = (
    <>
      {action}
      <ArrowRight className="h-4 w-4 ml-2" aria-hidden="true" />
    </>
  );
  return (
    <div
      role="region"
      aria-label={title}
      data-next-step={id ?? ""}
      className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-primary/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-semibold">{title}</p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
      {href && !disabled ? (
        <Button asChild size="lg" className="w-full shrink-0 sm:w-auto">
          <Link href={href}>{label}</Link>
        </Button>
      ) : (
        <Button
          size="lg"
          className="w-full shrink-0 sm:w-auto"
          onClick={onClick}
          disabled={disabled || !onClick}
        >
          {label}
        </Button>
      )}
    </div>
  );
}
