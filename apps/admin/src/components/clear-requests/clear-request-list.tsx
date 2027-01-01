"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@tagit/ui";
import { HandHelping } from "lucide-react";

import {
  parseClearRequests,
  reasonLabel,
  reportLabel,
  type ClearRequest,
} from "@/lib/lifecycle/clear-requests";
import { upstreamErrorMessage } from "@/lib/upstream-error";

export const when = (iso: string): string => new Date(iso).toLocaleString();

/**
 * Owners' requests, open ones only or all of one item's. `reload` reads them
 * again, and so does a new `asOf`: pass what the screen was last read as.
 */
export function useClearRequests(tokenId?: string, asOf?: unknown) {
  const [requests, setRequests] = useState<ClearRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const query = tokenId === undefined ? "" : `?tokenId=${encodeURIComponent(tokenId)}`;
      const res = await fetch(`/api/catalog-proxy/clear-requests${query}`, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as unknown;
      const parsed = res.ok ? parseClearRequests(body) : null;
      if (parsed === null) {
        setError(res.ok ? "The answer could not be read." : upstreamErrorMessage(body, res.status));
        return;
      }
      setRequests(parsed);
      setError(null);
    } catch {
      setError("No answer from the server.");
    }
  }, [tokenId]);
  useEffect(() => {
    void reload();
  }, [reload, asOf]);
  return { requests, error, reload };
}

/** On the Resolve queue: owners who say they have the item and ask to clear the report. */
export function ClearRequestList() {
  const { requests, error } = useClearRequests();
  if (error === null && (requests === null || requests.length === 0)) return null;

  return (
    <Card className="border-warning/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HandHelping className="h-5 w-5 text-warning" />
          Owners asking to clear a report
        </CardTitle>
        <CardDescription>
          Each one tapped the item&apos;s own tag and confirmed on their phone. Nothing changes
          until you answer.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error !== null ? (
          <p role="alert" className="text-sm text-destructive">
            The requests could not be loaded, so some may be waiting. {error}
          </p>
        ) : (
          <ul className="divide-y">
            {(requests ?? []).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono font-medium">#{r.tokenId}</span>
                    {r.itemName ? <span>{r.itemName}</span> : null}
                    <Badge variant="outline">{reasonLabel(r.reason)}</Badge>
                    {r.report.kind === "stolen" ? (
                      <Badge variant="destructive">Reported stolen</Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Owner tapped the tag {when(r.tappedAt)} · Reported as:{" "}
                    {reportLabel(r.report.kind)}
                  </p>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/resolve/${r.tokenId}`}>Review request</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
