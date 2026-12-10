import type { RunFacts } from "@/lib/brand-make-items";
import type { SaleIntent } from "@/lib/brand-selling";

/**
 * A change Ask TAG IT has drafted. Shared by the server and the browser, so
 * it imports nothing that only runs on the server.
 *
 * A proposal is a suggestion, never an instruction: the browser shows it as a
 * card, a Manager presses Confirm, and the confirm action checks every field
 * again on the server as if the form on the Items page had sent it
 * (app/(brand)/products/assistant-actions.ts).
 */
export interface SaleProposal {
  intent: SaleIntent;
  /** The item's number, as text. */
  item: string;
  productId: string;
  productName: string;
  /** The new price, like "449.00"; null when taking the item off sale. */
  price: string | null;
  /** The price it is on sale at now, like "$499.00", when it is on sale. */
  currentPrice: string | null;
}

/**
 * A run of new items Ask TAG IT has drafted. Making items cannot be undone,
 * so a Manager presses twice: once to set the run up (nothing is made), once
 * to start it. Both presses are checked on the server like the Make items
 * page (app/(brand)/products/assistant-actions.ts).
 */
export interface MakeProposal {
  kind: "make";
  productId: string;
  productName: string;
  /** 1 to 100. */
  quantity: number;
  /** Lot and dates, only for a product that keeps them (cosmetics). */
  facts: RunFacts | null;
  /** The request named a lot or dates this product does not keep. */
  factsLeftOut: boolean;
}

export type Proposal = SaleProposal | MakeProposal;

export function isMakeProposal(proposal: Proposal): proposal is MakeProposal {
  return "kind" in proposal && proposal.kind === "make";
}

const SALE_INTENTS = new Set(["list", "reprice", "delist"]);
const isText = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;
const isOptionalText = (v: unknown, max: number) => v === undefined || isText(v, max);

/**
 * A draft from the answer stream, or null when it is not one of ours. The
 * stream comes from our own server, but a card is drawn only from a shape we
 * know, so a broken draft is dropped instead of breaking the chat.
 */
export function readProposal(value: unknown): Proposal | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v.kind === "make") {
    const facts = v.facts;
    const factsOk =
      facts === null ||
      (typeof facts === "object" &&
        facts !== null &&
        isOptionalText((facts as Record<string, unknown>).lot, 60) &&
        isOptionalText((facts as Record<string, unknown>).madeOn, 10) &&
        isOptionalText((facts as Record<string, unknown>).bestBefore, 10));
    const ok =
      isText(v.productId, 100) &&
      isText(v.productName, 200) &&
      typeof v.quantity === "number" &&
      Number.isInteger(v.quantity) &&
      v.quantity >= 1 &&
      v.quantity <= 100 &&
      factsOk &&
      typeof v.factsLeftOut === "boolean";
    return ok ? (value as MakeProposal) : null;
  }
  const ok =
    typeof v.intent === "string" &&
    SALE_INTENTS.has(v.intent) &&
    isText(v.item, 20) &&
    isText(v.productId, 100) &&
    isText(v.productName, 200) &&
    (v.price === null || isText(v.price, 20)) &&
    (v.currentPrice === null || isText(v.currentPrice, 30));
  return ok ? (value as SaleProposal) : null;
}

/** "40 items" / "1 item". */
export function itemCount(quantity: number): string {
  return `${quantity} ${quantity === 1 ? "item" : "items"}`;
}

/** "$1,234.50" from "1234.50". */
export function dollars(price: string): string {
  const [whole = "0", cents = "00"] = price.split(".");
  return `$${Number(whole).toLocaleString("en-US")}.${cents}`;
}

/** What Confirm reports once the change is made. */
export function doneWords(
  intent: SaleProposal["intent"],
  item: string,
  price: string | null,
): string {
  return intent === "delist"
    ? `Item ${item} is off sale.`
    : `Item ${item} is now on sale at ${dollars(price ?? "0.00")}.`;
}

/** The card's one-line summary. */
export function proposalWords(proposal: SaleProposal): string {
  const what = `item ${proposal.item} (${proposal.productName})`;
  switch (proposal.intent) {
    case "list":
      return `Put ${what} on sale at ${dollars(proposal.price ?? "0.00")}`;
    case "reprice":
      return `Change the price of ${what} to ${dollars(proposal.price ?? "0.00")}`;
    case "delist":
      return `Take ${what} off sale`;
  }
}
