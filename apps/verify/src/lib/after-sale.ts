import "server-only";

import { createHash } from "node:crypto";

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
  const key = process.env.SERVICES_API_KEY?.trim();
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
}

/**
 * Ask the API server to hand the shopper over. Only ever called after this
 * server has checked the tag's code again. Any answer that is not a clear
 * "go" with a safe address sends the shopper nowhere.
 */
export async function openHandoff(request: HandoffRequest): Promise<HandoffAnswer> {
  const key = process.env.SERVICES_API_KEY?.trim();
  if (!key) {
    logFailure("after-sale-open", "no services key on this server");
    return { kind: "unavailable" };
  }
  try {
    const res = await fetch(`${SERVICES_URL}/api/v1/after-sale/open`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: `Bearer ${key}`,
      },
      // Exactly these five. There is no field for an address.
      body: JSON.stringify({
        tagHash: request.tagHash,
        tokenId: request.tokenId,
        counter: request.counter,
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
 * Did this POST come from one of our own pages? The browser says so in
 * `Origin`; a form posted from another site names that site there. With no
 * `Origin` at all, only a browser's own word that the request is same-origin
 * counts. Anything else is no.
 */
export function fromOwnPage(headers: Pick<Headers, "get">, requestUrl: string): boolean {
  let own: string;
  try {
    own = (headers.get("x-forwarded-host") ?? headers.get("host") ?? new URL(requestUrl).host)
      .trim()
      .toLowerCase();
  } catch {
    return false;
  }
  if (own === "") return false;
  const origin = headers.get("origin");
  if (origin !== null) {
    try {
      const from = new URL(origin);
      return from.protocol !== "null" && from.host.toLowerCase() === own;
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
