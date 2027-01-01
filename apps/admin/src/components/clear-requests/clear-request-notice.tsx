"use client";

import Link from "next/link";
import { Button } from "@tagit/ui";
import { HandHelping } from "lucide-react";

import { reasonLabel, warningFor } from "@/lib/lifecycle/clear-requests";
import { useClearRequests, when } from "./clear-request-list";

/**
 * On the Assets page of a reported item: the owner has asked to clear the
 * report. Staff can clear it from there too, so they must see that somebody
 * asked, and the warning about a theft. It only leads to the Resolve page,
 * where the request is answered; nothing here answers it.
 */
export function ClearRequestNotice({ tokenId, asOf }: { tokenId: string; asOf?: unknown }) {
  const { requests, error } = useClearRequests(tokenId, asOf);

  if (error !== null) {
    return (
      <p role="alert" className="text-sm text-destructive">
        It could not be checked whether the owner asked to clear this report. {error}
      </p>
    );
  }
  const latest = requests?.[0];
  if (latest === undefined || latest.status !== "open") return null;
  const warning = warningFor(latest);

  return (
    <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <HandHelping className="h-4 w-4 text-warning" aria-hidden="true" /> The owner asks to clear
        this report
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Owner says: {reasonLabel(latest.reason)} · Tapped the tag {when(latest.tappedAt)}
      </p>
      {warning !== null ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {warning}
        </p>
      ) : null}
      <Button asChild size="sm" variant="outline" className="mt-2">
        <Link href={`/resolve/${tokenId}`}>Review the owner&apos;s request</Link>
      </Button>
    </div>
  );
}
