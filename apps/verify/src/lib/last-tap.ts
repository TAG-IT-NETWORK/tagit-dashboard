import "server-only";

/**
 * When a new tap link of an item's tag was last opened (RESET-19).
 *
 * The API server keeps, for every tag, the moment its newest fresh tap link was
 * first opened (the one-time link store, TAP-T10). This asks it for that one
 * time: `GET {SERVICES_URL}/api/v1/tap-links/last/{tokenId}?tag={tag hash}`,
 * with the platform key this server already holds for the tap links. The tag
 * is the one the REGISTRY has bound to the item, read by the caller; the API
 * server answers from that tag's row only, so a tap recorded under any other
 * tag id never counts for the item.
 *
 * WHAT THE TIME IS. The moment the link was first opened, from TAG IT's own
 * tap log. It is not on the chain. And it is not the moment the tag was held
 * to a phone: a tag has no clock, so a link read off the tag and opened a day
 * later counts from the day it was opened.
 *
 * It is only ever a time. The API server does not send, and this module would
 * not pass on, who tapped, on what device, or where.
 *
 * Three answers, kept apart on purpose:
 *
 *   at           the time of the last real tap
 *   never        the API server answered, and no tap of the item is recorded
 *   unavailable  no answer: not configured, a timeout, an error, an API server
 *                from before this route, or an answer that cannot be read
 *
 * "unavailable" must never be read as "never". The item answer shows both as
 * "unknown", but only one of them is a fact about the item.
 *
 * Never throws: an item answer must not fail because this read did.
 */
import { SERVICES_URL } from "./services";
import { tapLinkKey } from "./services-keys";

export type LastTap = { kind: "at"; at: Date } | { kind: "never" } | { kind: "unavailable" };

/** The item answer is a public, cached read: it does not wait long for this. */
const LAST_TAP_TIMEOUT_MS = 2_500;

/** The form the API server takes an item number in: a positive whole number, 18 digits at most. */
const TOKEN_ID = /^[1-9]\d{0,17}$/;

/** A tag hash as the registry gives it: 0x and 64 hex characters. */
const TAG_HASH = /^0x[0-9a-fA-F]{64}$/;

/** An ISO time as the API server writes it. */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

const UNAVAILABLE: LastTap = { kind: "unavailable" };

function logFailure(why: string): void {
  console.error(JSON.stringify({ evt: "last-tap", unavailable: why }));
}

/** Read the API server's answer strictly. Anything unexpected is "unavailable". */
export function readLastTap(tokenId: string, body: unknown): LastTap {
  if (typeof body !== "object" || body === null) return UNAVAILABLE;
  const { tokenId: echoed, lastOpenedAt } = body as { tokenId?: unknown; lastOpenedAt?: unknown };
  // The answer must be about the item that was asked for.
  if (echoed !== tokenId) return UNAVAILABLE;
  if (lastOpenedAt === null) return { kind: "never" };
  if (typeof lastOpenedAt !== "string" || !ISO_TIME.test(lastOpenedAt)) return UNAVAILABLE;
  const at = new Date(lastOpenedAt);
  if (Number.isNaN(at.getTime())) return UNAVAILABLE;
  return { kind: "at", at };
}

export async function fetchLastTap(tokenId: string, tagHash: string): Promise<LastTap> {
  // Nothing from the caller reaches the address unless it has exactly these forms.
  if (!TOKEN_ID.test(tokenId) || !TAG_HASH.test(tagHash)) return UNAVAILABLE;
  const key = tapLinkKey()?.key;
  if (!key) {
    // Without the key this server cannot open tap links either; say so here too.
    logFailure("not configured");
    return UNAVAILABLE;
  }
  try {
    const address = `${SERVICES_URL}/api/v1/tap-links/last/${tokenId}?tag=${tagHash.toLowerCase()}`;
    const res = await fetch(address, {
      headers: { accept: "application/json", authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(LAST_TAP_TIMEOUT_MS),
    });
    // 404: an API server from before this route existed. Not worth a log line
    // on every item read.
    if (res.status === 404) return UNAVAILABLE;
    if (res.status !== 200) {
      logFailure(`status ${res.status}`);
      return UNAVAILABLE;
    }
    const read = readLastTap(tokenId, await res.json());
    if (read.kind === "unavailable") logFailure("answer could not be read");
    return read;
  } catch (err) {
    logFailure(
      err instanceof Error && err.name === "TimeoutError" ? "timed out" : "request failed",
    );
    return UNAVAILABLE;
  }
}
