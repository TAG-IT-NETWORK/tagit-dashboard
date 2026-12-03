import { clientKey, createRateLimitStore } from "@/lib/rate-limit";
import {
  AFTER_SALE_RATE_LIMIT,
  AFTER_SALE_RATE_WINDOW_SECONDS,
  deviceFromCookie,
  fromOwnPage,
  isAfterSaleAction,
  isTapValue,
  openHandoff,
  recheckTap,
  tapPageFor,
} from "@/lib/after-sale";

/**
 * POST /api/after-sale — a shopper pressed "Start a return", "Check
 * warranty", "Book a repair" or "Shop again" on a verified tap page
 * (RESET-13, RESET-20; SEC-RESET-002 v0.3 section 3).
 *
 * The form carries the tap link (the same two values the tap page was opened
 * with), the action, and which of our tap pages it was on. NOTHING ELSE IN
 * THE REQUEST IS USED: there is no field for an address to go to, and one
 * that is sent is never read.
 *
 * In order, and it stops at the first no:
 *   1. The POST must come from one of our own pages (`fromOwnPage`), so that
 *      another site cannot start a hand-off for the shopper.
 *   2. The tag's code is checked AGAIN (`recheckTap`), with the item it
 *      belongs to, which must be one the tap page calls verified: released or
 *      owned. The one-time link is NOT opened again here: a press is not a
 *      tap.
 *   3. The API server is asked to hand the shopper over. It asks the one-time
 *      link store, reading only, whether this is still the newest tap of that
 *      tag, opened by this phone at most ten minutes ago, and only then
 *      stores the record and answers with the brand's saved address. The
 *      phone is the cookie the tap page set (same-site, so it is not sent
 *      with a post from another site). A link no tap page ever opened is
 *      refused there.
 *   4. This server looks at the address once more (`safeBrandUrl`).
 *   5. 303 to that address, with `Referrer-Policy: no-referrer`.
 *
 * Any no after step 1 sends the shopper back to their own tap page. A tap
 * that is over shows as such there ("This check has expired"). When the
 * button could not be followed for another reason (the brand has no such
 * address any more, our side failed, too many presses), the page is told to
 * say so in a line. No address is ever shown.
 *
 * There is no GET: nothing is created by loading a page, so link previews
 * and crawlers cannot create or use up anything.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NEVER_CACHED = { "cache-control": "no-store", "referrer-policy": "no-referrer" } as const;

function refuse(status: number, extra: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { ...NEVER_CACHED, ...extra } });
}

function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { ...NEVER_CACHED, location } });
}

export async function POST(req: Request): Promise<Response> {
  if (!fromOwnPage(req.headers, req.url)) return refuse(403);

  const form = await req.formData().catch(() => null);
  const action = form?.get("action");
  const picc = form?.get("picc");
  const cmac = form?.get("cmac");
  if (!isAfterSaleAction(action) || !isTapValue(picc) || !isTapValue(cmac)) return refuse(400);

  // Their own tap page, on this host: where every "no" below ends up. The
  // form says which tap page it was on; see tapPageFor for how little of that
  // is believed. `later` adds a word for the page to say that the button did
  // not open; a tap that is simply over needs none, the page says so itself.
  const from = form?.get("from");
  const back = tapPageFor(from, picc, cmac, req.url);
  const later = tapPageFor(from, picc, cmac, req.url, { notice: true });

  const decision = await createRateLimitStore().hit(
    clientKey(req.headers, "after-sale"),
    AFTER_SALE_RATE_LIMIT,
    AFTER_SALE_RATE_WINDOW_SECONDS,
  );
  if (!decision.allowed) return seeOther(later);

  const device = deviceFromCookie(req.headers, req.url);
  if (device === null) return seeOther(back);

  const tap = await recheckTap(picc, cmac);
  if (tap === null) return seeOther(back);

  // The tag's own two values go along for when this server calls with its
  // narrow key: the API server then checks them itself (RESET-23).
  const answer = await openHandoff({ ...tap, device, action, raw: { picc, cmac } });
  if (answer.kind === "go") return seeOther(answer.url);
  return seeOther(answer.kind === "tap-again" ? back : later);
}
