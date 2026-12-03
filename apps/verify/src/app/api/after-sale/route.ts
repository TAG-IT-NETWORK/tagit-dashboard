import { clientKey, createRateLimitStore } from "@/lib/rate-limit";
import { deviceFromCookie, fromOwnPage, isAfterSaleAction, openHandoff } from "@/lib/after-sale";
import { uidToTagHash } from "@/lib/contract";
import { resolveTap } from "@/lib/resolve";

/**
 * POST /api/after-sale — a shopper pressed "Start a return", "Check
 * warranty", "Book a repair" or "Shop again" on a verified tap page
 * (RESET-13, RESET-20; SEC-RESET-002 v0.3 section 3).
 *
 * The form carries the tap link (the same two values the tap page was opened
 * with) and the action. NOTHING ELSE IN THE REQUEST IS USED: there is no
 * field for an address, and one that is sent is never read.
 *
 * In order, and it stops at the first no:
 *   1. The POST must come from one of our own pages (`fromOwnPage`), so that
 *      another site cannot start a hand-off for the shopper.
 *   2. The tap is checked AGAIN, exactly as the tap page checked it: the
 *      tag's code, the item it belongs to, and the one-time link store, which
 *      passes only the newest tap of that tag, opened by this phone, at most
 *      ten minutes ago. The phone is the cookie the tap page set (same-site,
 *      so it is not sent with a post from another site).
 *   3. The item must be one the tap page calls verified: released or owned.
 *   4. The API server stores the record and answers with the brand's saved
 *      address. This server looks at it once more (`safeBrandUrl`).
 *   5. 303 to that address, with `Referrer-Policy: no-referrer`.
 *
 * Any no after step 1 sends the shopper back to their own tap page, which
 * then says what is true now ("This check has expired", most often). No
 * reason is given here and no address is shown.
 *
 * There is no GET: nothing is created by loading a page, so link previews
 * and crawlers cannot create or use up anything.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A press every few seconds is a person. More is not. */
export const AFTER_SALE_RATE_LIMIT = 20;
export const AFTER_SALE_RATE_WINDOW_SECONDS = 600;

const NEVER_CACHED = { "cache-control": "no-store", "referrer-policy": "no-referrer" } as const;

/** The tap link's two values: hex, as the tag writes them. */
const TAP_VALUE = /^[0-9a-fA-F]{8,128}$/;

/** Released (3) or owned (4): the states the tap page shows as verified. */
const isVerifiedState = (state: number): boolean => state === 3 || state === 4;

function refuse(status: number, extra: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { ...NEVER_CACHED, ...extra } });
}

function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { ...NEVER_CACHED, location } });
}

export async function POST(req: Request): Promise<Response> {
  if (!fromOwnPage(req.headers, req.url)) return refuse(403);

  const decision = await createRateLimitStore().hit(
    clientKey(req.headers, "after-sale"),
    AFTER_SALE_RATE_LIMIT,
    AFTER_SALE_RATE_WINDOW_SECONDS,
  );
  if (!decision.allowed) return refuse(429, { "retry-after": String(decision.resetSeconds) });

  const form = await req.formData().catch(() => null);
  const action = form?.get("action");
  const picc = form?.get("picc");
  const cmac = form?.get("cmac");
  if (
    !isAfterSaleAction(action) ||
    typeof picc !== "string" ||
    typeof cmac !== "string" ||
    !TAP_VALUE.test(picc) ||
    !TAP_VALUE.test(cmac)
  ) {
    return refuse(400);
  }

  // Their own tap page, on this host. Where every "no" below ends up.
  const back = new URL(
    `/sun?picc=${encodeURIComponent(picc)}&cmac=${encodeURIComponent(cmac)}`,
    req.url,
  ).toString();

  const device = deviceFromCookie(req.headers, req.url);
  if (device === null) return seeOther(back);

  const tap = await resolveTap(picc, cmac, { device }).catch(() => null);
  if (!tap || tap.kind !== "resolved" || !isVerifiedState(tap.asset.state)) return seeOther(back);

  const answer = await openHandoff({
    tagHash: uidToTagHash(tap.uid),
    tokenId: tap.tokenId.toString(),
    counter: tap.counter,
    device,
    action,
  });
  if (answer.kind !== "go") return seeOther(back);

  return seeOther(answer.url);
}
