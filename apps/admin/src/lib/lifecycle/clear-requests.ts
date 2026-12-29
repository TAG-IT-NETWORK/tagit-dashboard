/**
 * Owners' requests to clear a report (SEC-RESET-002 section 11, flow B): what
 * the console reads from tagit-services and the words staff see. Pure, no
 * React, so the rules can be tested.
 */

export interface ClearRequest {
  id: string;
  tokenId: string;
  itemName: string | null;
  reason: string;
  /** When the owner's tap of the item's own tag was opened. */
  tappedAt: string;
  createdAt: string;
  report: { kind: string | null; at: string | null };
  needsCustomerCheck: boolean;
  status: "open" | "cleared" | "declined" | "closed";
  decision: { reason: string | null; actor: string; at: string } | null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const STATUSES = ["open", "cleared", "declined", "closed"] as const;

/**
 * Null when the row cannot be read. `needsCustomerCheck` is false ONLY when
 * the server says exactly that: anything else shows the warning.
 */
export function parseClearRequest(raw: unknown): ClearRequest | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const [id, tokenId, reason, tappedAt, createdAt] = [
    r.id,
    r.tokenId,
    r.reason,
    r.tappedAt,
    r.createdAt,
  ].map(text);
  const status = STATUSES.find((s) => s === r.status);
  if (!id || !tokenId || !reason || !tappedAt || !createdAt || !status) return null;
  const report = (r.report ?? {}) as Record<string, unknown>;
  const decision = r.decision as Record<string, unknown> | null | undefined;
  return {
    id,
    tokenId,
    itemName: text(r.itemName),
    reason,
    tappedAt,
    createdAt,
    report: { kind: text(report.kind), at: text(report.at) },
    needsCustomerCheck: r.needsCustomerCheck !== false,
    status,
    decision: decision
      ? {
          reason: text(decision.reason),
          actor: text(decision.actor) ?? "unknown",
          at: text(decision.at) ?? "",
        }
      : null,
  };
}

/** Null when the answer is not a list of requests. */
export function parseClearRequests(body: unknown): ClearRequest[] | null {
  const rows = (body as { requests?: unknown } | null)?.requests;
  if (!Array.isArray(rows)) return null;
  const parsed = rows.map(parseClearRequest);
  // A row that cannot be read is said, not skipped: staff would not know it is there.
  return parsed.some((r) => r === null) ? null : (parsed as ClearRequest[]);
}

const REASONS: Record<string, string> = {
  "found-it": "Found it",
  "got-it-back": "Got it back",
  "reported-by-mistake": "Reported by mistake",
};
export const reasonLabel = (reason: string): string => REASONS[reason] ?? reason;

const REPORTS: Record<string, string> = {
  lost: "Lost",
  stolen: "Stolen",
  counterfeit: "Suspected counterfeit",
  damaged: "Damaged",
  other: "Other",
};
export const reportLabel = (kind: string | null): string =>
  kind === null ? "No reason on record" : (REPORTS[kind] ?? kind);

/** Shown before staff may approve. Null when no question has to be asked first. */
export function warningFor(
  request: Pick<ClearRequest, "needsCustomerCheck" | "report">,
): string | null {
  if (!request.needsCustomerCheck) return null;
  const why =
    request.report.kind === "stolen"
      ? "This item was reported stolen."
      : request.report.kind === null
        ? "We have no record of why this item was reported."
        : "Our record does not say plainly why this item was reported.";
  return `${why} Whoever holds the phone and the item may not be the rightful owner. Confirm with your own customer, through your own channel, before you approve.`;
}

export type Answer = { tone: "good" | "bad"; text: string };

/** What an approve did, in words. Never says "nothing changed" unless the server did. */
export function approveAnswer(httpOk: boolean, status: number, body: unknown): Answer {
  const b = (body ?? {}) as Record<string, unknown>;
  if (httpOk && b.ok === true) {
    if (b.resolved === true)
      return { tone: "good", text: "The report is cleared. The item is back with the same owner." };
    const [have, need] = [Number(b.approvals), Number(b.quorum)];
    return {
      tone: "good",
      text: `Approval ${Number.isFinite(have) ? have : 1} of ${Number.isFinite(need) ? need : 2} is recorded. A second approver must approve with their own wallet, in Resolution Actions on this page. Then press Approve again to finish.`,
    };
  }
  const said = text(b.message) ?? text(b.error);
  // 500 and up, or no answer: it may have gone through.
  if (status >= 500 || status === 0) {
    return {
      tone: "bad",
      text: `${said ? `${said.replace(/[.\s]+$/, "")}. ` : ""}Check the approvals on this page before you press Approve again.`,
    };
  }
  return { tone: "bad", text: said ?? `The approval was refused (${status}).` };
}
