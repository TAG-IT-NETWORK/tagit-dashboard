import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  NOTHING_OFFERED,
  deviceFromCookie,
  fetchOffered,
  fromOwnPage,
  isAfterSaleAction,
  openHandoff,
  readOffered,
  safeBrandUrl,
  tapPageFor,
} from "../after-sale";

const DEVICE_ID = "AbCdEfGhIjKlMnOpQrStUv";
const DEVICE = createHash("sha256").update(DEVICE_ID).digest("hex");
const OWN = "https://verify.tagit.network/api/after-sale";
const GO = `https://help.aura.example/returns?tagit_ref=${"ab".repeat(16)}`;

const headers = (init: Record<string, string>) => new Headers(init);
const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("SERVICES_API_KEY", "server-side-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the four actions", () => {
  it("are return, warranty, repair and shop, and nothing else", () => {
    for (const action of ["return", "warranty", "repair", "shop"]) {
      expect(isAfterSaleAction(action)).toBe(true);
    }
    for (const other of ["refund", "", "RETURN", null, undefined, 1, ["return"]]) {
      expect(isAfterSaleAction(other)).toBe(false);
    }
  });
});

describe("what the brand offers, as this server reads it", () => {
  it("keeps only the actions it knows, in its own order", () => {
    expect(readOffered({ actions: ["repair", "refund", "return", "return"], shop: true })).toEqual({
      actions: ["return", "repair"],
      shop: true,
    });
  });

  it.each([null, undefined, "yes", 7, [], { actions: "return" }, { shop: "true" }, { shop: 1 }])(
    "reads %j as nothing offered",
    (body) => {
      expect(readOffered(body)).toEqual(NOTHING_OFFERED);
    },
  );

  it("asks the API server with the server-side key, and never caches the answer", async () => {
    fetchMock.mockResolvedValue(answer(200, { actions: ["return"], shop: false }));
    expect(await fetchOffered("65")).toEqual({ actions: ["return"], shop: false });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/v1\/after-sale\/65$/);
    expect(init.headers.authorization).toBe("Bearer server-side-key");
    expect(init.cache).toBe("no-store");
    expect(init.method ?? "GET").toBe("GET");
  });

  it.each<[string, () => void]>([
    ["the API server says no", () => fetchMock.mockResolvedValue(answer(403, {}))],
    ["the API server fails", () => fetchMock.mockResolvedValue(answer(500, {}))],
    ["the request fails", () => fetchMock.mockRejectedValue(new Error("network"))],
    [
      "the answer is not JSON",
      () => fetchMock.mockResolvedValue(new Response("<html>", { status: 200 })),
    ],
  ])("offers nothing, and never throws, when %s", async (_why, arrange) => {
    arrange();
    expect(await fetchOffered("65")).toEqual(NOTHING_OFFERED);
  });

  it("offers nothing, quietly, when the API server does not have the route yet", async () => {
    fetchMock.mockResolvedValue(answer(404, {}));
    expect(await fetchOffered("65")).toEqual(NOTHING_OFFERED);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("does not ask at all without a key, or for something that is not an item number", async () => {
    expect(await fetchOffered("../admin")).toEqual(NOTHING_OFFERED);
    expect(await fetchOffered("0")).toEqual(NOTHING_OFFERED);
    vi.stubEnv("SERVICES_API_KEY", "");
    expect(await fetchOffered("65")).toEqual(NOTHING_OFFERED);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("an address this server will send a shopper to", () => {
  it("takes https on a host name", () => {
    expect(safeBrandUrl(GO)).toBe(GO);
  });

  it.each([
    "http://help.aura.example/returns",
    "javascript:alert(1)",
    "data:text/html,hi",
    "//evil.example/",
    "/sun?picc=AA",
    "https://user:pw@aura.example/",
    "https://aura.example@evil.example/",
    "https://aura.example:8443/",
    "https://203.0.113.7/",
    "https://localhost/",
    "",
    null,
    undefined,
    7,
    { url: GO },
  ])("refuses %j", (value) => {
    expect(safeBrandUrl(value)).toBeNull();
  });
});

describe("handing a shopper over", () => {
  const request = {
    tagHash: `0x${"a1".repeat(32)}`,
    tokenId: "65",
    counter: 7,
    device: DEVICE,
    action: "return" as const,
  };

  it("sends exactly five fields, none of them an address, and goes where the API server says", async () => {
    fetchMock.mockResolvedValue(answer(200, { url: GO }));
    expect(await openHandoff(request)).toEqual({ kind: "go", url: GO });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/v1\/after-sale\/open$/);
    expect(init.method).toBe("POST");
    expect(init.headers.authorization).toBe("Bearer server-side-key");
    expect(Object.keys(JSON.parse(init.body)).sort()).toEqual([
      "action",
      "counter",
      "device",
      "tagHash",
      "tokenId",
    ]);
  });

  it("an extra field on the request object never reaches the API server", async () => {
    fetchMock.mockResolvedValue(answer(200, { url: GO }));
    await openHandoff({ ...request, url: "https://evil.example/" } as never);
    expect(fetchMock.mock.calls[0]![1].body).not.toContain("evil.example");
  });

  it.each<[string, Response, string]>([
    ["the tap's window is closed", answer(409, { error: "TAP_WINDOW_CLOSED" }), "tap-again"],
    [
      "the brand does not offer it",
      answer(404, { error: "AFTER_SALE_NOT_OFFERED" }),
      "not-offered",
    ],
    ["the API server fails", answer(500, {}), "unavailable"],
    ["the key is refused", answer(403, {}), "unavailable"],
    ["the answer has no address", answer(200, {}), "unavailable"],
    ["the address is not https", answer(200, { url: "http://help.aura.example/" }), "unavailable"],
    ["the address is a script", answer(200, { url: "javascript:alert(1)" }), "unavailable"],
    ["the address names a port", answer(200, { url: "https://aura.example:8443/" }), "unavailable"],
  ])("goes nowhere when %s", async (_why, response, kind) => {
    fetchMock.mockResolvedValue(response);
    expect(await openHandoff(request)).toEqual({ kind });
  });

  it("goes nowhere when the request fails, or there is no key", async () => {
    fetchMock.mockRejectedValue(new Error("network"));
    expect(await openHandoff(request)).toEqual({ kind: "unavailable" });
    vi.stubEnv("SERVICES_API_KEY", "");
    fetchMock.mockClear();
    expect(await openHandoff(request)).toEqual({ kind: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("a post from one of our own pages", () => {
  it("is one whose Origin is this host, over the same scheme", () => {
    expect(fromOwnPage(headers({ origin: "https://verify.tagit.network" }), OWN)).toBe(true);
  });

  it.each([
    ["another site", { origin: "https://evil.example" }],
    ["a lookalike host", { origin: "https://verify.tagit.network.evil.example" }],
    ["this host over plain http", { origin: "http://verify.tagit.network" }],
    ["an Origin that is not an address", { origin: "verify.tagit.network" }],
    [
      "another site that claims to be same-origin",
      { origin: "https://evil.example", "sec-fetch-site": "same-origin" },
    ],
    ["no Origin and a cross-site mark", { "sec-fetch-site": "cross-site" }],
    ["no Origin and a same-site mark", { "sec-fetch-site": "same-site" }],
    ["no Origin and no mark at all", {}],
    ["the word null and a cross-site mark", { origin: "null", "sec-fetch-site": "cross-site" }],
    ["the word null and a same-site mark", { origin: "null", "sec-fetch-site": "same-site" }],
    ["the word null and no mark at all", { origin: "null" }],
  ])("is not one from %s", (_what, init) => {
    expect(fromOwnPage(headers(init as Record<string, string>), OWN)).toBe(false);
  });

  it("with no Origin, takes only the browser's own word that it is same-origin", () => {
    expect(fromOwnPage(headers({ "sec-fetch-site": "same-origin" }), OWN)).toBe(true);
  });

  it("the word null, which a browser sends when told to send no referrer, counts as no Origin", () => {
    expect(fromOwnPage(headers({ origin: "null", "sec-fetch-site": "same-origin" }), OWN)).toBe(
      true,
    );
    expect(fromOwnPage(headers({ origin: "NULL", "sec-fetch-site": "same-origin" }), OWN)).toBe(
      true,
    );
  });

  it("judges against the host and scheme the shopper used, behind a proxy too", () => {
    const init = {
      origin: "https://verify.tagit.network",
      "x-forwarded-host": "verify.tagit.network",
      "x-forwarded-proto": "https",
    };
    expect(fromOwnPage(headers(init), "http://10.0.0.5:3000/api/after-sale")).toBe(true);
    expect(fromOwnPage(headers({ origin: "https://10.0.0.5:3000" }), OWN)).toBe(false);
  });
});

describe("the phone, read from the cookie", () => {
  it("is the SHA-256 of the id the tap page set", () => {
    expect(
      deviceFromCookie(headers({ cookie: `a=b; __Host-tap-device=${DEVICE_ID}; c=d` }), OWN),
    ).toBe(DEVICE);
  });

  it("uses the plain cookie name off https, and not the other way round", () => {
    const local = "http://localhost:3000/api/after-sale";
    expect(deviceFromCookie(headers({ cookie: `tap-device=${DEVICE_ID}` }), local)).toBe(DEVICE);
    expect(deviceFromCookie(headers({ cookie: `tap-device=${DEVICE_ID}` }), OWN)).toBeNull();
  });

  it("does not believe a request header that only looks like the middleware's", () => {
    expect(deviceFromCookie(headers({ "x-tap-device": DEVICE_ID }), OWN)).toBeNull();
  });

  it.each([
    "",
    "__Host-tap-device=",
    "__Host-tap-device=short",
    `__Host-tap-device=${DEVICE_ID}x`,
    "other=1",
  ])("is nothing for the cookie header %j", (cookie) => {
    expect(deviceFromCookie(headers(cookie ? { cookie } : {}), OWN)).toBeNull();
  });
});

describe("the tap page a shopper is sent back to", () => {
  const PICC = "00112233445566778899AABBCCDDEEFF";
  const CMAC = "0011223344556677";
  const SUN = `https://verify.tagit.network/sun?picc=${PICC}&cmac=${CMAC}`;
  const back = (from: unknown) => tapPageFor(from, PICC, CMAC, OWN);

  it("is the product-code page they were on, with the same tap link and nothing else", () => {
    expect(back("/01/09506000134352/21/SN-1")).toBe(
      `https://verify.tagit.network/01/09506000134352/21/SN-1?picc=${PICC}&cmac=${CMAC}`,
    );
    expect(back("/01/09506000134352/21/SN%201")).toContain("/21/SN%201?picc=");
  });

  it.each([undefined, null, "", "/sun", 7, ["/01/1"], "/asset/65", "/api/buy", "/01/", "/01"])(
    "is the plain tap page for %j",
    (from) => {
      expect(back(from)).toBe(SUN);
    },
  );

  it.each([
    "https://evil.example/01/1",
    "//evil.example/01/1",
    "/\\evil.example/01/1",
    "/01/../admin",
    "/01/%2e%2e/admin",
    "/01/%2E%2E/admin",
    "/01/1/../../api/buy",
    "/01/./1",
    "/01//evil.example",
    "/01/1?next=//evil.example",
    "/01/1#x",
    "/01/1/",
    "/01/1 2",
    "/01/" + "a".repeat(400),
  ])("is the plain tap page for a path that is not what it seems: %j", (from) => {
    expect(back(from)).toBe(SUN);
  });

  it("can carry the word that tells the page a button did not open, and nothing else", () => {
    expect(tapPageFor("/sun", PICC, CMAC, OWN, { notice: true })).toBe(`${SUN}&service=later`);
    expect(tapPageFor("/01/1/21/2", PICC, CMAC, OWN, { notice: true })).toBe(
      `https://verify.tagit.network/01/1/21/2?picc=${PICC}&cmac=${CMAC}&service=later`,
    );
  });

  it("is on this host even when the request reached us under another name", () => {
    expect(
      tapPageFor("/01/1/21/2", PICC, CMAC, "https://preview-abc.vercel.app/api/after-sale"),
    ).toBe(`https://preview-abc.vercel.app/01/1/21/2?picc=${PICC}&cmac=${CMAC}`);
  });
});

describe("RESET-23: with the tap page's narrow key, the raw tap and nothing else", () => {
  const NARROW = "tap-page-key-for-this-test";
  const RAW = { picc: "C0B3BC65B478806A87BAAB9C2468168E", cmac: "E5E80B33FDDDE2A8" };
  const request = {
    tagHash: `0x${"a1".repeat(32)}`,
    tokenId: "65",
    counter: 7,
    device: DEVICE,
    action: "return" as const,
  };

  beforeEach(() => {
    vi.stubEnv("TAP_PAGE_API_KEY", NARROW);
  });

  it("reads what the brand offers with the narrow key, never the old one", async () => {
    fetchMock.mockResolvedValue(answer(200, { actions: ["return"], shop: false }));

    expect(await fetchOffered("65")).toEqual({ actions: ["return"], shop: false });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.headers).toMatchObject({ authorization: `Bearer ${NARROW}` });
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain("server-side-key");
  });

  it("hands over with the tag's own two values: no tag id, no counter, no address", async () => {
    fetchMock.mockResolvedValue(answer(200, { url: GO }));

    expect(await openHandoff({ ...request, raw: RAW })).toEqual({ kind: "go", url: GO });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.headers).toMatchObject({ authorization: `Bearer ${NARROW}` });
    expect(JSON.parse(init.body as string)).toEqual({
      picc: RAW.picc,
      cmac: RAW.cmac,
      tokenId: "65",
      device: DEVICE,
      action: "return",
    });
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain("server-side-key");
  });

  it("has nothing it may send without the raw values: no request, and the shopper goes nowhere", async () => {
    expect(await openHandoff(request)).toEqual({ kind: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a tap the API server does not accept sends the shopper nowhere", async () => {
    for (const status of [400, 403, 503]) {
      fetchMock.mockResolvedValue(answer(status, { error: "TAP_CODE_INVALID" }));
      expect(await openHandoff({ ...request, raw: RAW })).toEqual({ kind: "unavailable" });
    }
    fetchMock.mockResolvedValue(answer(409, { error: "TAP_WINDOW_CLOSED" }));
    expect(await openHandoff({ ...request, raw: RAW })).toEqual({ kind: "tap-again" });
  });

  it("works with the old key removed from this host", async () => {
    vi.stubEnv("SERVICES_API_KEY", "");
    fetchMock.mockResolvedValue(answer(200, { url: GO }));

    expect(await openHandoff({ ...request, raw: RAW })).toEqual({ kind: "go", url: GO });
  });
});

describe("RESET-23: before the switch, the hand-off is the one sent before", () => {
  it("with only the old key set, the raw values are held back", async () => {
    const RAW = { picc: "C0B3BC65B478806A87BAAB9C2468168E", cmac: "E5E80B33FDDDE2A8" };
    fetchMock.mockResolvedValue(answer(200, { url: GO }));

    await openHandoff({
      tagHash: `0x${"a1".repeat(32)}`,
      tokenId: "65",
      counter: 7,
      device: DEVICE,
      action: "return",
      raw: RAW,
    });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.headers).toMatchObject({ authorization: "Bearer server-side-key" });
    expect(JSON.parse(init.body as string)).toEqual({
      tagHash: `0x${"a1".repeat(32)}`,
      tokenId: "65",
      counter: 7,
      device: DEVICE,
      action: "return",
    });
  });
});
