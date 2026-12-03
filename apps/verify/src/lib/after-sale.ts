import "server-only";

import { createHash } from "node:crypto";

import { uidToTagHash } from "./contract";
import { getAsset, getTokenByTag } from "./contract.server";
import { getMasterKey } from "./resolve";
import { verifySunUrl } from "./sdm";
import { tapPageKey } from "./services-keys";
import { isTapDeviceId, tapDeviceCookieName } from "./tap-device-cookie";

/**
 * After-sale actions on a verified tap page (RESET-13, RESET-20), per
 * SEC-RESET-002 v0.3 section 3.
 *
 * Four things a shopper can follow: start a return, check warranty, book a
 * repair, shop again. Each goes to an address the BRAND has on record at the
 * API server. This server never takes an address from a request, never shows
 * one on the page, and learns it only in the answer to a hand-off it has just
 * checked.
 *
 * Two calls to the API server, both with the server-side key:
 *   fetchOffered  which of the four the item's brand offers (no address).
 *                 Any doubt is "nothing": the page then shows no button.
 *   openHandoff   a shopper pressed one, and this server has re-checked the
 *                 tap. The API server checks the tap's window once more,
 *                 stores the record and answers with the address.
 */

const SERVICES_URL = process.env.SERVICES_URL || "https://api.tagit.network";

/** The offer is read beside the product; it must never hold a page up for long. */
export const OFFER_TIMEOUT_MS = 2_500;
export const HANDOFF_TIMEOUT_MS = 8_000;

/**
 * A press every few seconds is a person; more is not. Counted per network
 * address, and a shop's Wi-Fi is one address for everybody in it, so the
 * number is generous. What really bounds this route is that every press needs
 * a live tap opened by the same phone.
 */
export const AFTER_SALE_RATE_LIMIT = 60;
export const AFTER_SALE_RATE_WINDOW_SECONDS = 600;

export const SERVICE_ACTIONS = ["return", "warranty", "repair"] as const;
export type ServiceAction = (typeof SERVICE_ACTIONS)[number];
export const AFTER_SALE_ACTIONS = [...SERVICE_ACTIONS, "shop"] as const;
export type AfterSaleAction = (typeof AFTER_SALE_ACTIONS)[number];

export interface Offered {
  actions: ServiceAction[];
  shop: boolean;
}

export const NOTHING_OFFERED: Offered = { actions: [], shop: false };

export function isAfterSaleAction(value: unknown): value is AfterSaleAction {
  return typeof value === "string" && (AFTER_SALE_ACTIONS as readonly string[]).includes(value);
}

/** The API server's answer, read strictly: only the actions we know, in our order. */
export function readOffered(body: unknown): Offered {
  if (typeof body !== "object" || body === null) return NOTHING_OFFERED;
  const { actions, shop } = body as { actions?: unknown; shop?: unknown };
  const named = Array.isArray(actions) ? actions : [];
  return {
    actions: SERVICE_ACTIONS.filter((action) => named.includes(action)),
    shop: shop === true,
  };
}

function logFailure(evt: string, why: string): void {
  console.error(JSON.stringify({ evt, unavailable: why }));
}

/** Which of the four the item's brand offers. Never throws. */
export async function fetchOffered(tokenId: string): Promise<Offered> {
  const key = tapPageKey()?.key;
  if (!key || !/^[1-9]\d{0,17}$/.test(tokenId)) return NOTHING_OFFERED;
  try {
    const res = await fetch(`${SERVICES_URL}/api/v1/after-sale/${tokenId}`, {
      headers: { accept: "application/json", authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(OFFER_TIMEOUT_MS),
    });
    // 404: an API server from before this route existed. Nothing is offered,
    // and that is not worth a log line on every tap.
    if (res.status === 404) return NOTHING_OFFERED;
    if (res.status !== 200) {
      logFailure("after-sale-offer", `status ${res.status}`);
      return NOTHING_OFFERED;
    }
    return readOffered(await res.json());
  } catch (err) {
    logFailure(
      "after-sale-offer",
      err instanceof Error && err.name === "TimeoutError" ? "timed out" : "request failed",
    );
    return NOTHING_OFFERED;
  }
}

/**
 * An address this server will redirect a shopper to: https, a host name, no
 * user name, password or port. The API server has already held it to the
 * brand's own domain list; this is the last look before the redirect, so that
 * a wrong answer from there can never become a redirect to something else.
 */
export function safeBrandUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 700) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") {
    return null;
  }
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname)) return null;
  return url.toString();
}

export type HandoffAnswer =
  | { kind: "go"; url: string }
  /** The tap is no longer the newest one opened by this phone in the last ten minutes. */
  | { kind: "tap-again" }
  | { kind: "not-offered" }
  | { kind: "unavailable" };

export interface HandoffRequest {
  tagHash: string;
  tokenId: string;
  counter: number;
  /** SHA-256 (hex) of the phone's device id. */
  device: string;
  action: AfterSaleAction;
  /**
   * The two values the tag itself wrote into the link. Sent in place of
   * `tagHash` and `counter` when this server calls with its narrow key: the
   * API server then checks the tag's code itself (RESET-23).
   */
  raw?: { picc: string; cmac: string };
}

/**
 * Ask the API server to hand the shopper over. Only ever called after this
 * server has checked the tag's code again. Any answer that is not a clear
 * "go" with a safe address sends the shopper nowhere.
 */
export async function openHandoff(request: HandoffRequest): Promise<HandoffAnswer> {
  const use = tapPageKey();
  if (!use) {
    logFailure("after-sale-open", "no services key on this server");
    return { kind: "unavailable" };
  }
  // The narrow key may only send the raw tap; the API server refuses anything
  // else from it.
  if (use.narrow && !request.raw) {
    logFailure("after-sale-open", "no raw tap to send with the narrow key");
    return { kind: "unavailable" };
  }
  const { key } = use;
  const tap = use.narrow
    ? { picc: request.raw!.picc, cmac: request.raw!.cmac }
    : { tagHash: request.tagHash, counter: request.counter };
  try {
    const res = await fetch(`${SERVICES_URL}/api/v1/after-sale/open`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: `Bearer ${key}`,
      },
      // The tap, the item, the phone and the action. There is no field for an address.
      body: JSON.stringify({
        ...tap,
        tokenId: request.tokenId,
        device: request.device,
        action: request.action,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(HANDOFF_TIMEOUT_MS),
    });
    if (res.status === 409) return { kind: "tap-again" };
    if (res.status === 404) return { kind: "not-offered" };
    if (res.status !== 200) {
      logFailure("after-sale-open", `status ${res.status}`);
      return { kind: "unavailable" };
    }
    const body = (await res.json()) as { url?: unknown } | null;
    const url = safeBrandUrl(body?.url);
    if (!url) {
      logFailure("after-sale-open", "answer not understood");
      return { kind: "unavailable" };
    }
    return { kind: "go", url };
  } catch (err) {
    logFailure(
      "after-sale-open",
      err instanceof Error && err.name === "TimeoutError" ? "timed out" : "request failed",
    );
    return { kind: "unavailable" };
  }
}

/**
 * Did this POST come from one of our own pages?
 *
 * The browser says where a form was posted from in `Origin`: scheme and host.
 * A form on another site names that site there. But a browser that has been
 * told to send no referrer writes the word `null` instead (a privacy setting,
 * an extension, a `noreferrer` form), and some send no `Origin` at all. For
 * those, the browser's own `Sec-Fetch-Site: same-origin` is the only thing
 * that counts: a page cannot set that header, and another site's post never
 * carries it. Anything else is no.
 */
export function fromOwnPage(headers: Pick<Headers, "get">, requestUrl: string): boolean {
  let ownHost: string;
  let ownScheme: string;
  try {
    const url = new URL(requestUrl);
    ownHost = (headers.get("x-forwarded-host") ?? headers.get("host") ?? url.host)
      .trim()
      .toLowerCase();
    ownScheme = `${(headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")).trim().toLowerCase()}:`;
  } catch {
    return false;
  }
  if (ownHost === "") return false;
  const origin = headers.get("origin");
  if (origin !== null && origin.trim().toLowerCase() !== "null") {
    try {
      const from = new URL(origin);
      return from.protocol === ownScheme && from.host.toLowerCase() === ownHost;
    } catch {
      return false;
    }
  }
  return headers.get("sec-fetch-site") === "same-origin";
}

/**
 * The phone's device id as the tap-link store knows it: SHA-256 of the id in
 * the cookie the tap page set. Read from the COOKIE only. A request header
 * with the same name as the middleware's is not believed here: the middleware
 * does not run on this route, so that header would be the caller's own word.
 */
export function deviceFromCookie(headers: Pick<Headers, "get">, requestUrl: string): string | null {
  let secure = false;
  try {
    secure =
      new URL(requestUrl).protocol === "https:" || headers.get("x-forwarded-proto") === "https";
  } catch {
    return null;
  }
  const name = tapDeviceCookieName(secure);
  const jar = headers.get("cookie") ?? "";
  for (const part of jar.split(";")) {
    const at = part.indexOf("=");
    if (at === -1) continue;
    if (part.slice(0, at).trim() !== name) continue;
    const id = part.slice(at + 1).trim();
    return isTapDeviceId(id) ? createHash("sha256").update(id).digest("hex") : null;
  }
  return null;
}

/** The tap link's two values: hex, as the tag writes them. */
const TAP_VALUE = /^[0-9a-fA-F]{8,128}$/;

export function isTapValue(value: unknown): value is string {
  return typeof value === "string" && TAP_VALUE.test(value);
}

export interface CheckedTap {
  tagHash: string;
  tokenId: string;
  counter: number;
}

/**
 * Check the tap again before a hand-off: the tag's code, the item the tag
 * belongs to, and that the item is one the tap page shows as verified
 * (released or owned). Null for anything else, and for any read that fails.
 *
 * It does NOT open the one-time link again. Opening it is what a tap page
 * does; a press of a button is not a tap, and must not be counted as one or
 * be able to stand in for one. Whether this is still the newest tap of its
 * tag, opened by this phone in the last ten minutes, is asked of the link
 * store by the API server (`openHandoff`), which reads it and writes nothing:
 * a link that no tap page ever opened is refused there.
 */
export async function recheckTap(picc: string, cmac: string): Promise<CheckedTap | null> {
  try {
    const key = getMasterKey();
    if (!key) return null;
    const read = verifySunUrl(picc, cmac, key);
    if (!read.valid) return null;
    const tagHash = uidToTagHash(read.uid);
    const tokenId = (await getTokenByTag(tagHash)) as bigint;
    if (tokenId <= 0n) return null;
    const asset = await getAsset(tokenId);
    // Released (3) or owned (4): the states the tap page shows as verified.
    if (asset.state !== 3 && asset.state !== 4) return null;
    return { tagHash, tokenId: tokenId.toString(), counter: read.counter };
  } catch {
    return null;
  }
}

/** What a tap page is told when a button could not be followed just now. */
export const SERVICE_NOTICE_PARAM = "service";
export const SERVICE_NOTICE_LATER = "later";

/** A product-code tap page: /01/ and path segments of plain characters. */
const PRODUCT_CODE_PATH = /^\/01\/[A-Za-z0-9%._~-]+(?:\/[A-Za-z0-9%._~-]+)*$/;

/**
 * The shopper's own tap page, to send them back to when a hand-off does not
 * go ahead. A tap page is `/sun` or a product-code page under `/01/`; the
 * form says which one it was on (`from`). That value is the caller's own
 * word, so it is only ever used as a path on THIS host: anything that is not
 * one of the two, or that would leave this host, falls back to `/sun`, which
 * shows the same tap.
 */
export function tapPageFor(
  from: unknown,
  picc: string,
  cmac: string,
  requestUrl: string,
  options: { notice?: boolean } = {},
): string {
  const own = new URL(requestUrl);
  const query =
    `?picc=${encodeURIComponent(picc)}&cmac=${encodeURIComponent(cmac)}` +
    (options.notice ? `&${SERVICE_NOTICE_PARAM}=${SERVICE_NOTICE_LATER}` : "");
  const plain = new URL(`/sun${query}`, own.origin).toString();
  if (typeof from !== "string" || from.length > 300 || !PRODUCT_CODE_PATH.test(from)) return plain;
  let back: URL;
  try {
    back = new URL(from, own.origin);
  } catch {
    return plain;
  }
  // The address must come out of the parser exactly as it went in: a ".."
  // (written out or as %2e) would be folded away and land somewhere else on
  // this host. And never another host, whatever the pattern let through.
  if (back.origin !== own.origin || back.pathname !== from) return plain;
  back.search = query;
  back.hash = "";
  return back.toString();
}
