"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Repeat } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@tagit/ui";
import {
  swapBlockedReason,
  swapOptions,
  swapOutcome,
  type SwapOutcome,
  type SwapProductOption,
} from "@/lib/catalog/swap-logic";
import { canPublishCatalog, type CatalogRole } from "@/lib/catalog/template-logic";
import { ST } from "@/lib/lifecycle/logic";

/**
 * The product an item shows, and the button that gives it another one. For
 * test chips: a chip can be linked to one item only, so a used chip is reused
 * by changing the product and keeping the item.
 */
export function SwapProductCard({
  tokenId,
  stateCode,
  role,
  onChanged,
}: {
  tokenId: string;
  stateCode: number | null;
  role: CatalogRole | null;
  onChanged: () => void;
}) {
  const [current, setCurrent] = useState<{ name: string | null; image: string | null } | null>(
    null,
  );
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<SwapProductOption[] | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [reason, setReason] = useState("");
  const [ownerAck, setOwnerAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<SwapOutcome | null>(null);

  const isAdmin = canPublishCatalog(role);
  const blocked = swapBlockedReason(stateCode);
  const owned = stateCode === ST.CLAIMED;
  const ready = templateId !== "" && reason.trim() !== "" && (!owned || ownerAck);

  const loadCurrent = useCallback(async () => {
    try {
      const res = await fetch(`/api/catalog-proxy/assets/${tokenId}`, { cache: "no-store" });
      const b = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !b) return;
      setCurrent({
        name: typeof b.name === "string" && b.name !== "" ? b.name : null,
        image: typeof b.image === "string" && b.image.startsWith("https://") ? b.image : null,
      });
    } catch {
      // The line stays at "not loaded"; the swap itself does not depend on it.
    }
  }, [tokenId]);

  useEffect(() => {
    void loadCurrent();
  }, [loadCurrent]);

  const start = async () => {
    setOpen(true);
    setOutcome(null);
    setOptionsError(null);
    try {
      const res = await fetch("/api/catalog-proxy/templates", { cache: "no-store" });
      const list = swapOptions(await res.json().catch(() => null));
      if (!res.ok || !list) setOptionsError("The product list could not be loaded. Try again.");
      else setOptions(list);
    } catch {
      setOptionsError("The product list could not be loaded. Try again.");
    }
  };

  const run = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setOutcome(null);
    try {
      const res = await fetch("/api/catalog-proxy/swap-product", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tokenId,
          templateId,
          reason: reason.trim(),
          ...(owned ? { ownerAck } : {}),
        }),
      });
      const result = swapOutcome(await res.json().catch(() => null), res.ok);
      setOutcome(result);
      if (result.ok) {
        setOpen(false);
        setTemplateId("");
        setReason("");
        setOwnerAck(false);
        await loadCurrent();
        onChanged();
      }
    } catch {
      setOutcome({
        ok: false,
        text: "No answer from the server. Refresh the page to see whether the swap went through.",
        explorerUrl: null,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Product</CardTitle>
        <CardDescription>
          Reuse a test chip: give this item another product. The chip, the owner and the history
          stay.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3">
          {current?.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={current.image} alt="" className="h-12 w-12 rounded-md border object-cover" />
          )}
          <p className="text-sm font-medium" data-testid="current-product">
            {current === null ? "Product not loaded" : (current.name ?? "No product yet")}
          </p>
          {!open && (
            <Button
              size="sm"
              variant="outline"
              className="ml-auto"
              disabled={!isAdmin || blocked !== null}
              onClick={() => void start()}
            >
              <Repeat className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Swap product
            </Button>
          )}
        </div>

        {!open && (blocked ?? (!isAdmin ? "Only an admin can swap the product." : null)) && (
          <p className="text-xs text-muted-foreground">
            {blocked ?? "Only an admin can swap the product."}
          </p>
        )}

        {open && (
          <div className="space-y-3 rounded-md border p-3">
            {optionsError && <p className="text-sm text-destructive">{optionsError}</p>}
            <div className="space-y-1">
              <Label htmlFor="swap-product" className="text-xs">
                New product
              </Label>
              <select
                id="swap-product"
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                disabled={!options || busy}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">
                  {options
                    ? options.length > 0
                      ? "Choose a product"
                      : "No published products"
                    : "Loading…"}
                </option>
                {options?.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="swap-reason" className="text-xs">
                Reason (kept in the audit log)
              </Label>
              <Input
                id="swap-reason"
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. reuse a test chip"
                disabled={busy}
              />
            </div>
            {owned && (
              <label className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={ownerAck}
                  onChange={(e) => setOwnerAck(e.target.checked)}
                  disabled={busy}
                />
                This item belongs to someone. I understand its owner will see the new product.
              </label>
            )}
            <div className="flex gap-2">
              <Button size="sm" disabled={!ready || busy} onClick={() => void run()}>
                {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {busy ? "Swapping…" : `Swap product on #${tokenId}`}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {outcome && (
          <p
            role="status"
            className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${outcome.ok ? "border-success/40 bg-success/10" : "border-destructive/50 bg-destructive/10"}`}
          >
            {outcome.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
            )}
            <span>{outcome.text}</span>
            {outcome.explorerUrl && (
              <a
                href={outcome.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex items-center gap-1 text-xs underline"
              >
                tx <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
