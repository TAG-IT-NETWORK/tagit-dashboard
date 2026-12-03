/**
 * The two-part verdict (RESET-19, SEC-RESET-002 finding F3).
 *
 * One word used to carry two different claims. "authentic: true" meant "the
 * registry has a record in a good-looking state", and a reader took it to mean
 * "this physical item checked out". An item that was only minted, with no tag
 * on it at all, read as authentic.
 *
 * So the answer is split, and each part says only what it knows:
 *
 *   record status          what the registry says about the item's record
 *   physical verification  whether a real tap of the item's tag was seen
 *
 * Each is one of four words. `stale` is also what a reader should take any
 * answer to be once its `expires_at` has passed.
 *
 * WHERE EACH HALF COMES FROM. The record half is read from the registry and
 * anyone can re-derive it. The physical half is not on the chain:
 *   - on the tap route it is what the tap that was just made showed;
 *   - on the public item answer it is read from TAG IT's own tap log, and what
 *     that log holds is the moment a NEW TAP LINK of the tag was first opened.
 *     A tag has no clock, so the tag may have been read earlier than its link
 *     was opened. Describe it that way, never as "the item was seen".
 *
 * ONE WORD, TWO ROUTES. `stale` on the public item answer means the last tap
 * is more than 24 hours old; on the tap route it means the link itself is an
 * old one. Both say "a real tag, but not a current check".
 *
 * Pure functions, no I/O: the public item answer (`lib/verdict.ts`) and the tap
 * route (`/api/verify`) both use them, so the two cannot drift apart.
 */
export type VerdictStatus = "verified" | "failed" | "unknown" | "stale";

/** TAGITCore lifecycle codes this module names. */
const ACTIVATED = 3;
const CLAIMED = 4;
const FLAGGED = 5;
const RECYCLED = 6;

/**
 * Released for sale (ACTIVATED) or owned (CLAIMED): the only states the tap
 * page shows as a verified product, and so the only ones `authentic` /
 * `verified` may be true for. An item that is only MINTED or BOUND has not
 * been released; a FLAGGED or RECYCLED one is not in good standing.
 */
export function isReleasedState(state: number): boolean {
  return state === ACTIVATED || state === CLAIMED;
}

/**
 * What the registry's record says.
 *
 *   verified   released for sale, or owned
 *   failed     reported lost or stolen (FLAGGED), or retired (RECYCLED)
 *   unknown    not released yet (MINTED, BOUND), or a state this code does not know
 */
export function recordStatusOf(state: number): VerdictStatus {
  if (isReleasedState(state)) return "verified";
  if (state === FLAGGED || state === RECYCLED) return "failed";
  return "unknown";
}

/** How long a real tap counts as a current physical check: 24 hours. */
export const PHYSICAL_FRESH_SECONDS = 24 * 60 * 60;

/**
 * Whether a real tap of the item's tag was seen, for an answer given WITHOUT a
 * tap (the public item answer and the agent tools).
 *
 *   verified   a tag is bound, and a new tap link of it was opened at most 24
 *              hours ago
 *   stale      a tag is bound, and its newest tap link was opened longer ago
 *   unknown    no tag is bound, or no tap is on record, or the tap log could
 *              not be read (`lastTapAgeSeconds` is null for both)
 *
 * Never `failed`: nothing is being checked here. A tag whose code is wrong
 * fails on the tap route, at the moment of the tap.
 *
 * This says a tap link of the tag was opened. It does not say who opened it,
 * where, when the tag itself was read, that the tag is still on the item, or
 * anything about the product.
 */
export function physicalStatusOf(input: {
  chipBound: boolean;
  lastTapAgeSeconds: number | null;
}): VerdictStatus {
  if (!input.chipBound || input.lastTapAgeSeconds === null) return "unknown";
  return input.lastTapAgeSeconds <= PHYSICAL_FRESH_SECONDS ? "verified" : "stale";
}
