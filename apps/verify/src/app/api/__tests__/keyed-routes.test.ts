import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What a buyer sent is not the subject here: every request is taken as valid.
vi.mock("@/lib/card-checkout-request", () => ({
  parseCheckoutRequest: (body: unknown) => body,
}));
vi.mock("@/lib/buy-request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/buy-request")>()),
  parseBuyRequest: (body: unknown) => ({ ok: true, value: body }),
}));

import { POST as buy } from "@/app/api/buy/route";
import { GET as orderStatus } from "@/app/api/checkout/orders/[id]/route";
import { POST as checkout } from "@/app/api/checkout/route";

/**
 * RESET-23 (finding F4): the three routes of this server that call the API
 * server for a buyer: card checkout, the order's status, and buying.
 *
 * Before the switch they send the old key (and buying sends the relayer key
 * beside it). After it they send the tap page's own narrow key and NOTHING
 * else: the relayer key is not sent even while it is still set on this host,
 * so it can be taken off.
 */

const OLD = "old-master-key-for-this-test";
const RELAYER = "relayer-key-for-this-test";
const NARROW = "tap-page-key-for-this-test";
const TAP_LINK = "tap-link-key-for-this-test";
const ORDER = "ord_01JH0000000000000000000000";

const fetchMock = vi.fn();
let ip = 0;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A new address each time, so this server's own rate limit is not what is tested. */
const from = () => ({
  "x-forwarded-for": `198.51.100.${(ip = (ip % 250) + 1)}`,
  "content-type": "application/json",
});

const callCheckout = () =>
  checkout(
    new Request("https://verify.tagit.network/api/checkout", {
      method: "POST",
      headers: from(),
      body: JSON.stringify({ tokenId: "65", buyerWallet: `0x${"11".repeat(20)}` }),
    }),
  );
const callOrder = () =>
  orderStatus(
    new Request(`https://verify.tagit.network/api/checkout/orders/${ORDER}`, { headers: from() }),
    {
      params: Promise.resolve({ id: ORDER }),
    },
  );
const callBuy = () =>
  buy(
    new Request("https://verify.tagit.network/api/buy", {
      method: "POST",
      headers: from(),
      body: JSON.stringify({
        tokenId: "65",
        buyerWallet: `0x${"11".repeat(20)}`,
        paymentTxHash: `0x${"22".repeat(32)}`,
      }),
    }),
  );

const sentHeaders = (call = 0): Record<string, string> =>
  Object.fromEntries(
    Object.entries(
      (fetchMock.mock.calls[call] as [string, RequestInit])[1].headers as Record<string, string>,
    ).map(([name, value]) => [name.toLowerCase(), value]),
  );

beforeEach(() => {
  for (const name of [
    "SERVICES_API_KEY",
    "RELAYER_API_KEY",
    "TAP_PAGE_API_KEY",
    "TAP_LINK_API_KEY",
  ]) {
    vi.stubEnv(name, "");
  }
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => {
    if (url.endsWith("/api/v1/checkout/sessions")) {
      return json({ orderId: ORDER, url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    }
    if (url.includes("/api/v1/checkout/orders/")) {
      return json({ orderId: ORDER, tokenId: "65", state: "paid", onRegistry: false });
    }
    return json({ ok: true });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("no key on this server", () => {
  it("each route refuses, and asks the API server nothing", async () => {
    for (const call of [callCheckout, callOrder, callBuy]) {
      const res = await call();
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ ok: false, code: "NOT_CONFIGURED" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("the tap-link key is not a key for these routes", async () => {
    vi.stubEnv("TAP_LINK_API_KEY", TAP_LINK);
    for (const call of [callCheckout, callOrder, callBuy]) {
      expect((await call()).status).toBe(503);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("before the switch: the old key, as before", () => {
  beforeEach(() => {
    vi.stubEnv("SERVICES_API_KEY", OLD);
    vi.stubEnv("RELAYER_API_KEY", RELAYER);
  });

  it("checkout and the order's status send the old key", async () => {
    expect((await callCheckout()).status).toBe(200);
    expect((await callOrder()).status).toBe(200);
    expect(sentHeaders(0).authorization).toBe(`Bearer ${OLD}`);
    expect(sentHeaders(1).authorization).toBe(`Bearer ${OLD}`);
  });

  it("buying sends the old key and the relayer key beside it", async () => {
    expect((await callBuy()).status).toBe(200);
    expect(sentHeaders().authorization).toBe(`Bearer ${OLD}`);
    expect(sentHeaders()["x-relayer-key"]).toBe(RELAYER);
  });
});

describe("after the switch: the tap page's own key, and nothing else", () => {
  beforeEach(() => {
    // The old pair is still set on the host, as it will be right after the switch.
    vi.stubEnv("SERVICES_API_KEY", OLD);
    vi.stubEnv("RELAYER_API_KEY", RELAYER);
    vi.stubEnv("TAP_PAGE_API_KEY", NARROW);
  });

  it("checkout and the order's status send the narrow key", async () => {
    expect((await callCheckout()).status).toBe(200);
    expect((await callOrder()).status).toBe(200);
    expect(sentHeaders(0).authorization).toBe(`Bearer ${NARROW}`);
    expect(sentHeaders(1).authorization).toBe(`Bearer ${NARROW}`);
  });

  it("buying sends the narrow key and NO relayer key, although one is still set here", async () => {
    expect((await callBuy()).status).toBe(200);
    expect(sentHeaders().authorization).toBe(`Bearer ${NARROW}`);
    expect(sentHeaders()).not.toHaveProperty("x-relayer-key");
  });

  it("neither old key leaves this server on any of the three", async () => {
    await callCheckout();
    await callOrder();
    await callBuy();
    const sent = JSON.stringify(fetchMock.mock.calls);
    expect(sent).not.toContain(OLD);
    expect(sent).not.toContain(RELAYER);
  });

  it("all three keep working once the old pair is removed from this host", async () => {
    vi.stubEnv("SERVICES_API_KEY", "");
    vi.stubEnv("RELAYER_API_KEY", "");
    expect((await callCheckout()).status).toBe(200);
    expect((await callOrder()).status).toBe(200);
    expect((await callBuy()).status).toBe(200);
  });

  it("a refusal of the key by the API server is 'not configured' for checkout, never a pass", async () => {
    fetchMock.mockResolvedValue(json({ error: "NARROW_KEY_ROUTE_FORBIDDEN" }, 403));
    const res = await callCheckout();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, code: "NOT_CONFIGURED" });
  });
});
