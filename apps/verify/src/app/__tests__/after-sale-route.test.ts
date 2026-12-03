import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/after-sale (RESET-13, RESET-20), per SEC-RESET-002 v0.3 section 3.
 * The tests the review names: a valid tap passes; an edited code, over ten
 * minutes, another phone or a newer tap, and a post from another site fail; an
 * address passed in the request is ignored; no referrer is sent.
 */

const taps = vi.hoisted(() => ({ resolveTap: vi.fn() }));
vi.mock("@/lib/resolve", () => taps);

const limiter = vi.hoisted(() => ({ hit: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  clientKey: () => "rl:after-sale:test",
  createRateLimitStore: () => limiter,
}));

import * as route from "@/app/api/after-sale/route";
import { uidToTagHash } from "@/lib/contract";

const { POST } = route;

const DEVICE_ID = "AbCdEfGhIjKlMnOpQrStUv";
const DEVICE = createHash("sha256").update(DEVICE_ID).digest("hex");
const HOST = "https://verify.tagit.network";
const PICC = "00112233445566778899AABBCCDDEEFF";
const CMAC = "0011223344556677";
const UID = "04727B8AFF1890";
const BACK = `${HOST}/sun?picc=${PICC}&cmac=${CMAC}`;
const BRAND_PAGE = `https://help.aura.example/returns?tagit_ref=${"ab".repeat(16)}`;

const resolved = (state = 4, link: unknown = { kind: "again", secondsAgo: 40 }) => ({
  kind: "resolved",
  uid: UID,
  counter: 7,
  tokenId: 65n,
  asset: { owner: "0x0", timestamp: 0n, state, flags: 0n, reserved: 0n },
  metadataHash: null,
  link,
});

let fetchMock: ReturnType<typeof vi.fn>;

function press(
  fields: Record<string, string> = {},
  headers: Record<string, string> = {},
): Promise<Response> {
  const body = new URLSearchParams({ action: "return", picc: PICC, cmac: CMAC, ...fields });
  return POST(
    new Request(`${HOST}/api/after-sale`, {
      method: "POST",
      headers: {
        origin: HOST,
        cookie: `__Host-tap-device=${DEVICE_ID}`,
        "content-type": "application/x-www-form-urlencoded",
        ...headers,
      },
      body,
    }),
  );
}

beforeEach(() => {
  taps.resolveTap.mockReset().mockResolvedValue(resolved());
  limiter.hit.mockReset().mockResolvedValue({ allowed: true, resetSeconds: 0 });
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ url: BRAND_PAGE }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("SERVICES_API_KEY", "server-side-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const sentToApi = () =>
  JSON.parse(fetchMock.mock.calls[0]![1].body as string) as Record<string, unknown>;

describe("a valid tap", () => {
  it("passes: the tap is checked again, and the shopper is sent to the brand's saved address", async () => {
    const res = await press();

    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BRAND_PAGE);

    // The tap was checked again with the tap link and the phone from the cookie.
    expect(taps.resolveTap).toHaveBeenCalledWith(PICC, CMAC, { device: DEVICE });
    // What the API server is told comes from that check, not from the form.
    expect(sentToApi()).toEqual({
      tagHash: uidToTagHash(UID),
      tokenId: "65",
      counter: 7,
      device: DEVICE,
      action: "return",
    });
  });

  it("sends no referrer and is never cached", async () => {
    const res = await press();
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe("");
  });

  it.each(["return", "warranty", "repair", "shop"])("takes the action %s", async (action) => {
    const res = await press({ action });
    expect(res.status).toBe(303);
    expect(sentToApi().action).toBe(action);
  });

  it("passes for a released item as for an owned one", async () => {
    taps.resolveTap.mockResolvedValue(resolved(3, { kind: "fresh" }));
    expect((await press()).headers.get("location")).toBe(BRAND_PAGE);
  });
});

describe("an address passed in the request", () => {
  it.each(["url", "target", "returnUrl", "redirect", "next", "to"])(
    "is ignored when it is called %s: the shopper goes where the brand's record says",
    async (field) => {
      const res = await press({ [field]: "https://evil.example/collect" });
      expect(res.headers.get("location")).toBe(BRAND_PAGE);
      expect(JSON.stringify(sentToApi())).not.toContain("evil.example");
    },
  );

  it("cannot change the item, the counter or the phone either", async () => {
    await press({
      tokenId: "1",
      counter: "999",
      device: "f".repeat(64),
      tagHash: `0x${"0".repeat(64)}`,
    });
    expect(sentToApi()).toMatchObject({ tokenId: "65", counter: 7, device: DEVICE });
  });
});

describe("what fails, and where it ends", () => {
  const back = async (res: Response) => {
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BACK);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(fetchMock).not.toHaveBeenCalled();
  };

  it("an edited code: back to the tap page, and the API server is not asked", async () => {
    taps.resolveTap.mockResolvedValue({ kind: "counterfeit", reason: "CMAC mismatch" });
    await back(await press());
  });

  it("over ten minutes, another phone, or a newer tap: the link store says used", async () => {
    taps.resolveTap.mockResolvedValue({ kind: "link-used", uid: UID, counter: 7 });
    await back(await press());
  });

  it.each<[string, unknown]>([
    ["the link store did not answer", { kind: "link-unchecked", uid: UID, counter: 7 }],
    ["the tag has no item", { kind: "authentic-unbound", uid: UID, counter: 7 }],
    [
      "the registry could not be read",
      { kind: "lookup-failed", uid: UID, counter: 7, reason: "x" },
    ],
    ["this server has no tag key", { kind: "not-configured" }],
    ["an item that is not released yet", resolved(2)],
    ["an item that is only registered", resolved(1)],
    ["a reported item", resolved(5)],
    ["a retired item", resolved(6)],
  ])("%s: back to the tap page", async (_why, resolution) => {
    taps.resolveTap.mockResolvedValue(resolution);
    await back(await press());
  });

  it("the check itself failing: back to the tap page", async () => {
    taps.resolveTap.mockRejectedValue(new Error("boom"));
    await back(await press());
  });

  it("no phone cookie: back to the tap page, and the tap is not even checked", async () => {
    await back(await press({}, { cookie: "" }));
    expect(taps.resolveTap).not.toHaveBeenCalled();
  });

  it("a phone named only in a request header is not a phone", async () => {
    await back(await press({}, { cookie: "", "x-tap-device": DEVICE_ID }));
    expect(taps.resolveTap).not.toHaveBeenCalled();
  });

  it.each<[string, number, unknown]>([
    ["the API server says the window is closed", 409, { error: "TAP_WINDOW_CLOSED" }],
    ["the brand does not offer the action", 404, { error: "AFTER_SALE_NOT_OFFERED" }],
    ["the API server fails", 500, {}],
    [
      "the API server names an address that is not https",
      200,
      { url: "http://help.aura.example/" },
    ],
    ["the API server names a script address", 200, { url: "javascript:alert(1)" }],
  ])("%s: back to the tap page", async (_why, status, body) => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
    const res = await press();
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BACK);
  });
});

describe("which tap page a no goes back to", () => {
  const GS1 = "/01/09506000134352/21/SN-1";
  const usedLink = () =>
    taps.resolveTap.mockResolvedValue({ kind: "link-used", uid: UID, counter: 7 });

  it("the product-code page the shopper was on, with the same tap link", async () => {
    usedLink();
    const res = await press({ from: GS1 });
    expect(res.headers.get("location")).toBe(`${HOST}${GS1}?picc=${PICC}&cmac=${CMAC}`);
  });

  it("the plain tap page when the form names it, or names nothing", async () => {
    usedLink();
    expect((await press({ from: "/sun" })).headers.get("location")).toBe(BACK);
    expect((await press()).headers.get("location")).toBe(BACK);
  });

  it.each([
    "https://evil.example/01/1/21/2",
    "//evil.example/01/1/21/2",
    "/\\evil.example/01/1",
    "/01/../admin",
    "/01/%2e%2e/admin",
    "/01/1/../../api/buy",
    "/01/./1",
    "/01//evil.example",
    "/01/1/21/2?next=https://evil.example",
    "/01/1/21/2#x",
    "/asset/65",
    "/api/buy",
    "javascript:alert(1)",
    "/01/" + "a".repeat(400),
    "",
  ])("never leaves this host or the tap pages, whatever the form says: %j", async (from) => {
    usedLink();
    const location = (await press({ from })).headers.get("location")!;
    const url = new URL(location);
    expect(url.origin).toBe(HOST);
    expect(url.pathname === "/sun" || /^\/01\/[A-Za-z0-9%._~/-]+$/.test(url.pathname)).toBe(true);
    expect(url.pathname).not.toContain("..");
    expect(url.pathname).not.toContain("//");
    expect([...url.searchParams.keys()]).toEqual(["picc", "cmac"]);
    expect(location).not.toContain("evil.example");
  });

  it("where the shopper came from never changes where a yes goes", async () => {
    const res = await press({ from: GS1 });
    expect(res.headers.get("location")).toBe(BRAND_PAGE);
  });
});

describe("a post from another site", () => {
  it.each<[string, Record<string, string>]>([
    ["another site", { origin: "https://evil.example" }],
    ["a lookalike host", { origin: "https://verify.tagit.network.evil.example" }],
    ["a sandboxed page", { origin: "null" }],
  ])("from %s is refused before anything is read or checked", async (_what, headers) => {
    const res = await press({}, headers);
    expect(res.status).toBe(403);
    expect(res.headers.get("location")).toBeNull();
    expect(limiter.hit).not.toHaveBeenCalled();
    expect(taps.resolveTap).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("a request that is not a button press", () => {
  it.each<[string, Record<string, string>]>([
    ["an unknown action", { action: "refund" }],
    ["no tap link", { picc: "" }],
    ["a tap link that is not hex", { picc: "../../etc/passwd" }],
    ["a tap code that is not hex", { cmac: "<script>" }],
    ["a tap link far too long", { picc: "A".repeat(400) }],
  ])("%s is a 400, and nothing is checked", async (_what, fields) => {
    const res = await press(fields);
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();
    expect(taps.resolveTap).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("too many presses are told to wait", async () => {
    limiter.hit.mockResolvedValue({ allowed: false, resetSeconds: 42 });
    const res = await press();
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    expect(taps.resolveTap).not.toHaveBeenCalled();
  });

  it("nothing is created by loading an address: the route answers POST and nothing else", () => {
    expect(
      Object.keys(route).filter((name) => /^(GET|HEAD|PUT|PATCH|DELETE|OPTIONS)$/.test(name)),
    ).toEqual([]);
  });
});
