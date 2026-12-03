import "server-only";

/**
 * The keys this server calls the API server with (RESET-23, SEC-RESET-002
 * finding F4).
 *
 * This is a public host. It used to hold the API server's MASTER key, with the
 * relayer key beside it for the buy route; together those two open every staff
 * route and every route that makes the funded signer send a transaction. It
 * needs neither. Two narrow keys cover everything this server calls:
 *
 *   TAP_LINK_API_KEY   the one-time tap links: open, ready, last tap time
 *   TAP_PAGE_API_KEY   after-sale (offer, hand-off), card checkout (open,
 *                      order status) and the buy route's settle call, where it
 *                      also stands in for the relayer key
 *
 * The API server refuses each of them on every other route, and on the two
 * routes that name a tap it takes from them only the RAW tap (the two values
 * the tag itself produced), never a tag id and counter stated by the caller.
 * So a narrow key that leaks is worth no more than holding a real tag.
 *
 * THE SWITCH IS THE SETTING. While a narrow key is not set, the call falls
 * back to SERVICES_API_KEY and sends exactly what it sent before, so this
 * code can be released first and nothing changes. Setting the narrow key
 * switches that call to it and to the raw form; unsetting it switches back.
 * When both narrow keys are set, SERVICES_API_KEY and RELAYER_API_KEY are no
 * longer read by anything here and can be removed from this host.
 */
export interface ServicesKey {
  /** The bearer token to send. */
  key: string;
  /** True for a narrow key: then a tap must be sent in its raw form. */
  narrow: boolean;
}

function setting(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

function pick(narrowName: string): ServicesKey | null {
  const narrow = setting(narrowName);
  if (narrow !== null) return { key: narrow, narrow: true };
  const master = setting("SERVICES_API_KEY");
  return master !== null ? { key: master, narrow: false } : null;
}

/** For the one-time tap links: open, ready, last tap time. Null when this server has no key for them. */
export function tapLinkKey(): ServicesKey | null {
  return pick("TAP_LINK_API_KEY");
}

/** For after-sale, card checkout and settle. Null when this server has no key for them. */
export function tapPageKey(): ServicesKey | null {
  return pick("TAP_PAGE_API_KEY");
}
