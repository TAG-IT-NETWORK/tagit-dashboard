import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/after-sale (RESET-13, RESET-20), per SEC-RESET-002 v0.3 section 3.
 *
 * What this server decides is tested here against its real code: who may
 * post, the tag's code, the item's state, what is sent to the API server and
 * where the shopper ends up. The tag check's own parts (the code, the
 * registry) are stand-ins. Whether a tap is still the newest one, opened by
 * the same phone in the last ten minutes, is decided by the API server and
 * tested there, against the real link store and a real database; here it is
 * the API server's answer.
 */

const tag = vi.hoisted(() => ({ verifySunUrl: vi.fn() }));
vi.mock("@/lib/sdm", () => tag);

const registry = vi.hoisted(() => ({ getTokenByTag: vi.fn(), getAsset: vi.fn() }));
vi.mock("@/lib/contract.server", () => registry);

const keys = vi.hoisted(() => ({ getMasterKey: vi.fn() }));
vi.mock("@/lib/resolve", () => keys);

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
const LATER = `${BACK}&service=later`;
const BRAND_PAGE = `https://help.aura.example/returns?tagit_ref=${"ab".repeat(16)}`;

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
  keys.getMasterKey.mockReset().mockReturnValue(Buffer.alloc(16, 1));
  tag.verifySunUrl.mockReset().mockReturnValue({ valid: true, uid: UID, counter: 7 });
  registry.getTokenByTag.mockReset().mockResolvedValue(65n);
  registry.getAsset.mockReset().mockResolvedValue({ state: 4 });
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
  it("passes: the tag's code is checked again, and the shopper is sent to the brand's saved address", async () => {
    const res = await press();

    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BRAND_PAGE);

    expect(tag.verifySunUrl).toHaveBeenCalledWith(PICC, CMAC, expect.anything());
    // What the API server is told comes from that check and the cookie, not from the form.
    expect(sentToApi()).toEqual({
      tagHash: uidToTagHash(UID),
      tokenId: "65",
      counter: 7,
      device: DEVICE,
      action: "return",
    });
  });

  it("is one request to the API server, and it does not open the one-time link again", async () => {
    await press();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/api\/v1\/after-sale\/open$/);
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
    registry.getAsset.mockResolvedValue({ state: 3 });
    expect((await press()).headers.get("location")).toBe(BRAND_PAGE);
  });

  it("passes when the browser sends no referrer, on its own word that the post is same-origin", async () => {
    const res = await press({}, { origin: "null", "sec-fetch-site": "same-origin" });
    expect(res.headers.get("location")).toBe(BRAND_PAGE);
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

describe("what fails at this server, and where it ends", () => {
  const backWithoutAsking = async (res: Response) => {
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BACK);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(fetchMock).not.toHaveBeenCalled();
  };

  it("an edited code: back to the tap page, and the API server is not asked", async () => {
    tag.verifySunUrl.mockReturnValue({ valid: false, reason: "CMAC mismatch" });
    await backWithoutAsking(await press());
  });

  it.each<[string, () => void]>([
    ["a tag that belongs to no item", () => registry.getTokenByTag.mockResolvedValue(0n)],
    ["an item that is only registered", () => registry.getAsset.mockResolvedValue({ state: 1 })],
    ["an item that is not released yet", () => registry.getAsset.mockResolvedValue({ state: 2 })],
    ["a reported item", () => registry.getAsset.mockResolvedValue({ state: 5 })],
    ["a retired item", () => registry.getAsset.mockResolvedValue({ state: 6 })],
    [
      "the registry not answering about the tag",
      () => registry.getTokenByTag.mockRejectedValue(new Error("rpc")),
    ],
    [
      "the registry not answering about the item",
      () => registry.getAsset.mockRejectedValue(new Error("rpc")),
    ],
    ["this server having no tag key", () => keys.getMasterKey.mockReturnValue(null)],
    [
      "the tag check itself throwing",
      () =>
        tag.verifySunUrl.mockImplementation(() => {
          throw new Error("boom");
        }),
    ],
  ])("%s: back to the tap page, and the API server is not asked", async (_why, arrange) => {
    arrange();
    await backWithoutAsking(await press());
  });

  it("no phone cookie: back to the tap page, and the tag is not even checked", async () => {
    await backWithoutAsking(await press({}, { cookie: "" }));
    expect(tag.verifySunUrl).not.toHaveBeenCalled();
  });

  it("a phone named only in a request header is not a phone", async () => {
    await backWithoutAsking(await press({}, { cookie: "", "x-tap-device": DEVICE_ID }));
    expect(tag.verifySunUrl).not.toHaveBeenCalled();
  });
});

describe("what the API server says no to, and where it ends", () => {
  it("over ten minutes, another phone, a newer tap, or a link no page ever opened: back to the tap page, which says the check is over", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "TAP_WINDOW_CLOSED" }), { status: 409 }),
    );
    const res = await press();
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BACK);
  });

  it.each<[string, number, unknown]>([
    ["the brand has no address for the action any more", 404, { error: "AFTER_SALE_NOT_OFFERED" }],
    ["the API server fails", 500, {}],
    [
      "the API server names an address that is not https",
      200,
      { url: "http://help.aura.example/" },
    ],
    ["the API server names a script address", 200, { url: "javascript:alert(1)" }],
  ])(
    "%s: back to the tap page, told to say the button did not open",
    async (_why, status, body) => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
      const res = await press();
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe(LATER);
    },
  );

  it("too many presses from one network: back to the tap page with the same word, not an error page", async () => {
    limiter.hit.mockResolvedValue({ allowed: false, resetSeconds: 42 });
    const res = await press();
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(LATER);
    expect(tag.verifySunUrl).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("which tap page a no goes back to", () => {
  const GS1 = "/01/09506000134352/21/SN-1";
  const editedCode = () => tag.verifySunUrl.mockReturnValue({ valid: false, reason: "x" });

  it("the product-code page the shopper was on, with the same tap link", async () => {
    editedCode();
    const res = await press({ from: GS1 });
    expect(res.headers.get("location")).toBe(`${HOST}${GS1}?picc=${PICC}&cmac=${CMAC}`);
  });

  it("the plain tap page when the form names it, or names nothing", async () => {
    editedCode();
    expect((await press({ from: "/sun" })).headers.get("location")).toBe(BACK);
    expect((await press()).headers.get("location")).toBe(BACK);
  });

  it.each([
    "https://evil.example/01/1/21/2",
    "//evil.example/01/1/21/2",
    "/\\\\evil.example/01/1",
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
    editedCode();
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
    ["this host over plain http", { origin: "http://verify.tagit.network" }],
    [
      "a page that sends no referrer, from another site",
      { origin: "null", "sec-fetch-site": "cross-site" },
    ],
    [
      "a page that sends no referrer, from a sister site",
      { origin: "null", "sec-fetch-site": "same-site" },
    ],
    ["a page that sends no referrer and no word about where it is", { origin: "null" }],
  ])("from %s is refused before anything is read or checked", async (_what, headers) => {
    const res = await press({}, headers);
    expect(res.status).toBe(403);
    expect(res.headers.get("location")).toBeNull();
    expect(limiter.hit).not.toHaveBeenCalled();
    expect(tag.verifySunUrl).not.toHaveBeenCalled();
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
  ])("%s is a 400, and nothing is checked or counted", async (_what, fields) => {
    const res = await press(fields);
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();
    expect(limiter.hit).not.toHaveBeenCalled();
    expect(tag.verifySunUrl).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("nothing is created by loading an address: the route answers POST and nothing else", () => {
    expect(
      Object.keys(route).filter((name) => /^(GET|HEAD|PUT|PATCH|DELETE|OPTIONS)$/.test(name)),
    ).toEqual([]);
  });
});

describe("RESET-23: with the tap page's narrow key, the button sends the tag's own two values", () => {
  const NARROW = "tap-page-key-for-this-test";

  it("the API server is given the raw tap and the narrow key: no tag id, no counter, never the old key", async () => {
    vi.stubEnv("TAP_PAGE_API_KEY", NARROW);

    const res = await press();

    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(BRAND_PAGE);
    expect(sentToApi()).toEqual({
      picc: PICC,
      cmac: CMAC,
      tokenId: "65",
      device: DEVICE,
      action: "return",
    });
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${NARROW}`);
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain("server-side-key");
  });

  it("this server still checks the tag's code itself first: an edited code never reaches the API server", async () => {
    vi.stubEnv("TAP_PAGE_API_KEY", NARROW);
    tag.verifySunUrl.mockReturnValue({ valid: false, reason: "cmac mismatch" });

    const res = await press();

    expect(res.headers.get("location")).toBe(BACK);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a tap the API server does not accept sends the shopper back, never on", async () => {
    vi.stubEnv("TAP_PAGE_API_KEY", NARROW);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "TAG_NOT_THIS_ITEM" }), { status: 400 }),
    );

    const res = await press();

    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(LATER);
  });

  it("before the switch the request is the one sent before", async () => {
    await press();

    expect(sentToApi()).toEqual({
      tagHash: uidToTagHash(UID),
      tokenId: "65",
      counter: 7,
      device: DEVICE,
      action: "return",
    });
  });
});
