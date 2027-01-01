import { ST } from "@/lib/lifecycle/logic";

/** Product swap on the item page (pure, tested). The server holds the rules; this only words them. */

export interface SwapProductOption {
  id: string;
  label: string;
}

/** Products an item can be given: published at least once and not archived, by name. */
export function swapOptions(body: unknown): SwapProductOption[] | null {
  const templates = (body as { templates?: unknown } | null)?.templates;
  if (!Array.isArray(templates)) return null;
  const out: SwapProductOption[] = [];
  for (const raw of templates) {
    const t = (raw ?? {}) as Record<string, unknown>;
    if (typeof t.id !== "string" || typeof t.name !== "string") continue;
    if (t.status === "archived" || typeof t.version !== "number" || t.version < 1) continue;
    const extra = [t.brand, t.sku].filter((v): v is string => typeof v === "string" && v !== "");
    out.push({ id: t.id, label: [t.name, ...extra].join(" · ") });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** Why this item cannot be given another product, or null when it can. */
export function swapBlockedReason(state: number | null): string | null {
  switch (state) {
    case ST.BOUND:
    case ST.ACTIVATED:
    case ST.CLAIMED:
      return null;
    case ST.MINTED:
      return "This item has no chip yet, so there is nothing to reuse.";
    case ST.FLAGGED:
      return "This item is reported. Resolve the report first.";
    case ST.RECYCLED:
      return "This item is retired, so it cannot get another product.";
    default:
      return "The item's state is not known yet.";
  }
}

export interface SwapOutcome {
  ok: boolean;
  text: string;
  explorerUrl: string | null;
}

export function swapOutcome(body: unknown, httpOk: boolean): SwapOutcome {
  const b = (body ?? {}) as Record<string, unknown>;
  const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
  if (!httpOk || b.ok !== true) {
    // `message` is the sentence for people; `error` is usually a code.
    return {
      ok: false,
      text: str(b.message) ?? str(b.error) ?? "The swap failed.",
      explorerUrl: null,
    };
  }
  const name = str(b.productName) ?? "the new product";
  const text =
    b.live !== true
      ? `Swapped to ${name}. Its page will show it in about 15 minutes.`
      : b.changed === false
        ? `This item already shows ${name}.`
        : `This item now shows ${name}. The chip is the same.`;
  return { ok: true, text, explorerUrl: str(b.explorerUrl) };
}
