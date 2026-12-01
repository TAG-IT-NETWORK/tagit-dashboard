import { hasRole, type Role } from "@/lib/access";
import type { ItemState } from "@/lib/brand-items";

/**
 * A brand reports one of its own items: lost, stolen or damaged. PURE logic,
 * unit-tested without a server: who may do it, for which items the control is
 * shown, what is sent, and how untrusted answers are read.
 *
 * The rules that COUNT are in tagit-services (src/catalog/brand-report.ts):
 * a Manager of the brand, an item of that brand that the brand itself still
 * holds on the registry, one item at a time, a daily limit. Nothing here is
 * trusted there. What is here keeps the page honest: the control is shown
 * only where a report can work, and every refusal is said in plain words.
 *
 * A report cannot be undone from this app. Clearing one stays with TAG IT.
 */

/** Reporting an item: Managers only, like selling. Checked on the server. */
export function canReportItems(role: Role | null): boolean {
  return hasRole(role, "admin");
}

export const REPORT_REASONS = ["lost", "stolen", "damaged", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

const REASON_WORDS: Record<ReportReason, string> = {
  lost: "Lost",
  stolen: "Stolen",
  damaged: "Damaged",
  other: "Other",
};

export function reasonWords(reason: ReportReason): string {
  return REASON_WORDS[reason];
}

export function parseReportReason(value: unknown): ReportReason | null {
  return typeof value === "string" && (REPORT_REASONS as readonly string[]).includes(value)
    ? (value as ReportReason)
    : null;
}

/** The longest note the API takes. */
export const REPORT_NOTE_MAX = 200;

/**
 * The optional note as typed: trimmed, at most 200 characters, plain text on
 * one line. "" when nothing was typed. Null when it cannot be sent as it is:
 * a note is refused, never cut short or cleaned up behind the person's back.
 */
export function parseReportNote(value: unknown): string | null {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return null;
  const note = value.trim();
  if (note.length > REPORT_NOTE_MAX) return null;
  for (let i = 0; i < note.length; i++) {
    const code = note.charCodeAt(i);
    // Control characters, line breaks included (also the C1 block).
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return null;
  }
  return note;
}

/**
 * The states in which the report control is shown: the item has its tag and
 * has not been sold. The API decides for real, from the registry.
 */
export function isReportable(state: ItemState): boolean {
  return state === "tagged" || state === "ready" || state === "for-sale";
}

export interface ReportBody {
  reason: ReportReason;
  note?: string;
}

/** What is sent: a reason, and the note only when there is one. */
export function reportBody(reason: ReportReason, note: string): ReportBody {
  return note.length > 0 ? { reason, note } : { reason };
}

export type ReportResult =
  | {
      kind: "done";
      takenOffSale: boolean;
      /** Reported, but its listing could not be taken off sale. A person at TAG IT must. */
      stillOnSale: boolean;
    }
  | { kind: "already" }
  | { kind: "with-customer" }
  | { kind: "not-tagged" }
  | { kind: "retired" }
  | { kind: "changed" }
  | { kind: "limit" }
  | { kind: "off" }
  | { kind: "not-manager" }
  | { kind: "not-set-up" }
  | { kind: "gone" }
  | { kind: "failed" }
  | { kind: "unknown" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * What the API said. Done only when it names this item and says it is reported.
 *
 * Two different ways of not being done, and the difference matters because a
 * report cannot be undone from here:
 *   "failed"   the API refused, or could not start. Nothing was changed.
 *   "unknown"  we cannot tell. The answer never came, came broken, or the API
 *              said the registry call did not finish cleanly: the item may or
 *              may not be reported. The page must never say "nothing was
 *              changed" for this; it says to look again first.
 */
export function parseReportAnswer(status: number, body: unknown, itemNumber: string): ReportResult {
  if (status === 200) {
    if (!isRecord(body) || body.ok !== true || body.tokenId !== itemNumber)
      return { kind: "unknown" };
    if (body.reported === true && body.alreadyReported === false) {
      return {
        kind: "done",
        takenOffSale: body.takenOffSale === true,
        stillOnSale: body.stillOnSale === true,
      };
    }
    if (body.reported === false && body.alreadyReported === true) return { kind: "already" };
    return { kind: "unknown" };
  }
  const code = isRecord(body) ? body.error : undefined;
  if (status === 409 && code === "ITEM_NOT_HELD_BY_BRAND") return { kind: "with-customer" };
  if (status === 409 && code === "ITEM_NOT_TAGGED") return { kind: "not-tagged" };
  if (status === 409 && code === "ITEM_RETIRED") return { kind: "retired" };
  if (status === 409 && code === "ITEM_NOT_REPORTABLE") return { kind: "changed" };
  if (status === 409 && code === "BRAND_MINT_WALLET_MISSING") return { kind: "not-set-up" };
  if (status === 429 && code === "BRAND_REPORT_LIMIT") return { kind: "limit" };
  if (status === 403 && code === "BRAND_REPORT_OFF") return { kind: "off" };
  if (status === 403 && code === "BRAND_REPORT_MANAGERS_ONLY") return { kind: "not-manager" };
  if (status === 404) return { kind: "gone" };
  // The registry could not even be read, or it said a clear no, or reporting
  // is not set up: the API says nothing was sent.
  if (status === 502 && (code === "REGISTRY_UNAVAILABLE" || code === "REPORT_FAILED")) {
    return { kind: "failed" };
  }
  if (status === 503 && code === "REPORT_NOT_CONFIGURED") return { kind: "off" };
  // The API was busy with this brand's other reports and did not start this one.
  if (status === 503 && code === "REPORT_BUSY") return { kind: "failed" };
  // Any other refusal of the request itself (4xx) changed nothing.
  if (status >= 400 && status < 500) return { kind: "failed" };
  // Everything else, REPORT_NOT_CONFIRMED among it (the API's own word for
  // "the report may have gone through"): we do not know.
  return { kind: "unknown" };
}

/** Why it did not happen, in plain words. Never the API's own text. */
export function reportProblem(
  result: Exclude<ReportResult, { kind: "done" } | { kind: "already" }>,
): string {
  switch (result.kind) {
    case "with-customer":
      return "A customer has this item now, so your brand cannot report it. The owner can report it in the TAG IT app, or ask TAG IT. Nothing was changed.";
    case "not-tagged":
      return "This item has no tag attached yet, so there is nothing to report. Nothing was changed.";
    case "retired":
      return "This item is retired and cannot be reported. Nothing was changed.";
    case "changed":
      return "This item changed while it was being reported, and was not reported. Refresh the page and look again.";
    case "limit":
      return "Your brand has reached the number of items it can report in 24 hours. Nothing was changed. Try again later, or ask TAG IT.";
    case "off":
      return "Reporting items from here is switched off just now. Nothing was changed. Ask TAG IT to report the item for you.";
    case "not-manager":
      return "Only a Manager of your brand can report an item. Nothing was changed.";
    case "not-set-up":
      return "Your brand is not fully set up yet. Nothing was changed. Ask TAG IT to finish your brand's setup.";
    case "gone":
      return "This item could not be found among your brand's items. Refresh the page.";
    case "failed":
      return "That could not be done just now. Nothing was changed. Try again in a moment.";
    case "unknown":
      return "We could not confirm whether this item was reported. Refresh the page in a minute and look at the item before you try again.";
  }
}

/** The word a finished report leaves in the address bar. */
export function reportDoneCode(
  result: { kind: "done"; takenOffSale: boolean; stillOnSale: boolean } | { kind: "already" },
): string {
  if (result.kind === "already") return "reported-already";
  // Said first: it is the one outcome somebody still has to act on.
  if (result.stillOnSale) return "reported-still-on-sale";
  return result.takenOffSale ? "reported-off-sale" : "reported";
}

/** What the page says back for that word. Fixed sentences only; null for anything else. */
export function reportDoneWords(code: unknown): string | null {
  switch (code) {
    case "reported":
      return "Reported. Anyone who taps this item is now told it was reported.";
    case "reported-off-sale":
      return "Reported, and taken off sale. Anyone who taps this item is now told it was reported.";
    case "reported-still-on-sale":
      return "Reported. Anyone who taps this item is now told it was reported. It could not be taken off sale just now: tell TAG IT, so that is done by hand.";
    case "reported-already":
      return "This item was already reported. Nothing was changed.";
    default:
      return null;
  }
}
