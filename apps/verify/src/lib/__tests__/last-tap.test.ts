import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchLastTap, readLastTap } from "@/lib/last-tap";

/**
 * RESET-19: the read of "when was this item last tapped for real" from the API
 * server. Three answers that must never be mixed up: a time, never, and no
 * answer at all.
 */

const KEY = "platform-key-for-this-test-only";
const AT = "2026-12-01T10:00:00.000Z";
/** The tag the registry has bound to item 65, as these tests have it. */
const TAG = `0x${"c1".repeat(32)}`;

let savedKey: string | undefined;
let errors: ReturnType<typeof vi.spyOn>;

function answer(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  savedKey = process.env.SERVICES_API_KEY;
  process.env.SERVICES_API_KEY = KEY;
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  if (savedKey === undefined) delete process.env.SERVICES_API_KEY;
  else process.env.SERVICES_API_KEY = savedKey;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what it asks", () => {
  it("one GET for that item and its tag, with the platform key, never stored", async () => {
    const fetchMock = answer(200, { tokenId: "65", lastOpenedAt: AT });
    vi.stubGlobal("fetch", fetchMock);

    await fetchLastTap("65", TAG);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(new RegExp(`/api/v1/tap-links/last/65\\?tag=${TAG}$`));
    expect(init.method).toBeUndefined();
    expect(init.cache).toBe("no-store");
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["0"],
    ["-1"],
    ["1.5"],
    ["abc"],
    ["65/../../admin"],
    ["65?x=1"],
    [""],
    ["1234567890123456789"],
  ])("does not ask at all for the item number %j", async (tokenId) => {
    const fetchMock = answer(200, { tokenId, lastOpenedAt: AT });
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchLastTap(tokenId, TAG)).toEqual({ kind: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["no tag", ""],
    ["a short tag", "0x1234"],
    ["a tag without 0x", "c1".repeat(32)],
    ["a tag that is not hex", `0x${"zz".repeat(32)}`],
    ["a tag with more after it", `${`0x${"c1".repeat(32)}`}&tag=0x00`],
    ["a tag one byte too long", `0x${"c1".repeat(33)}`],
  ])("does not ask at all with %s", async (_name, tag) => {
    const fetchMock = answer(200, { tokenId: "65", lastOpenedAt: AT });
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchLastTap("65", tag)).toEqual({ kind: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the tag in lower case, whatever case the registry read came in", async () => {
    const fetchMock = answer(200, { tokenId: "65", lastOpenedAt: AT });
    vi.stubGlobal("fetch", fetchMock);

    await fetchLastTap("65", `0x${"C1".repeat(32)}`);

    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url.endsWith(`?tag=${TAG}`)).toBe(true);
  });

  it("does not ask without a key, says unavailable, and says why in the log", async () => {
    delete process.env.SERVICES_API_KEY;
    const fetchMock = answer(200, { tokenId: "65", lastOpenedAt: AT });
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchLastTap("65", TAG)).toEqual({ kind: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0]?.[0])).toContain("not configured");
  });
});

describe("the three answers", () => {
  it("a time", async () => {
    vi.stubGlobal("fetch", answer(200, { tokenId: "65", lastOpenedAt: AT }));

    expect(await fetchLastTap("65", TAG)).toEqual({ kind: "at", at: new Date(AT) });
    expect(errors).not.toHaveBeenCalled();
  });

  it("never: the API server answered, and there is no tap", async () => {
    vi.stubGlobal("fetch", answer(200, { tokenId: "65", lastOpenedAt: null }));

    expect(await fetchLastTap("65", TAG)).toEqual({ kind: "never" });
    expect(errors).not.toHaveBeenCalled();
  });

  it.each([
    ["a server error", 500, { error: "INTERNAL_ERROR" }],
    ["a refused key", 401, { error: "UNAUTHORIZED" }],
    ["a key of the wrong kind", 403, { error: "PLATFORM_ONLY" }],
    ["a bad request", 400, { error: "VALIDATION_ERROR" }],
  ])("%s is unavailable, never 'never', and is logged", async (_name, status, body) => {
    vi.stubGlobal("fetch", answer(status, body));

    expect(await fetchLastTap("65", TAG)).toEqual({ kind: "unavailable" });
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0]?.[0])).toContain("last-tap");
    expect(String(errors.mock.calls[0]?.[0])).not.toContain(KEY);
  });

  it("an API server from before this route (404) is unavailable, without a log line", async () => {
    vi.stubGlobal("fetch", answer(404, { error: "NOT_FOUND" }));

    expect(await fetchLastTap("65", TAG)).toEqual({ kind: "unavailable" });
    expect(errors).not.toHaveBeenCalled();
  });

  it("a request that fails or times out is unavailable, and it never throws", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connect ECONNREFUSED");
      }),
    );
    expect(await fetchLastTap("65", TAG)).toEqual({ kind: "unavailable" });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      }),
    );
    expect(await fetchLastTap("65", TAG)).toEqual({ kind: "unavailable" });
    expect(String(errors.mock.calls.at(-1)?.[0])).toContain("timed out");
  });

  it("an answer that is not JSON is unavailable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>gateway</html>", { status: 200 })),
    );

    expect(await fetchLastTap("65", TAG)).toEqual({ kind: "unavailable" });
  });
});

describe("reading the answer strictly", () => {
  it.each([
    ["nothing", null],
    ["a list", []],
    ["a string", "2026-12-01T10:00:00.000Z"],
    ["no time field at all", { tokenId: "65" }],
    ["a time for another item", { tokenId: "66", lastOpenedAt: AT }],
    ["no item named", { lastOpenedAt: AT }],
    ["the item as a number", { tokenId: 65, lastOpenedAt: AT }],
    ["a number for a time", { tokenId: "65", lastOpenedAt: 1_764_583_200 }],
    ["a date without a time", { tokenId: "65", lastOpenedAt: "2026-12-01" }],
    ["a time without a zone", { tokenId: "65", lastOpenedAt: "2026-12-01T10:00:00" }],
    ["words", { tokenId: "65", lastOpenedAt: "yesterday" }],
    ["a time that does not exist", { tokenId: "65", lastOpenedAt: "2026-13-45T99:99:99Z" }],
    ["an empty string", { tokenId: "65", lastOpenedAt: "" }],
    ["false", { tokenId: "65", lastOpenedAt: false }],
  ])("%s is unavailable, not 'never'", (_name, body) => {
    expect(readLastTap("65", body)).toEqual({ kind: "unavailable" });
  });

  it("takes a time with or without milliseconds", () => {
    expect(readLastTap("65", { tokenId: "65", lastOpenedAt: "2026-12-01T10:00:00Z" })).toEqual({
      kind: "at",
      at: new Date("2026-12-01T10:00:00.000Z"),
    });
    expect(readLastTap("65", { tokenId: "65", lastOpenedAt: AT })).toEqual({
      kind: "at",
      at: new Date(AT),
    });
  });

  it("ignores anything else the answer carries: only a time is ever taken", () => {
    const read = readLastTap("65", {
      tokenId: "65",
      lastOpenedAt: AT,
      device: "f".repeat(64),
      country: "FR",
      counter: 9,
    });
    expect(read).toEqual({ kind: "at", at: new Date(AT) });
    expect(Object.keys(read)).toEqual(["kind", "at"]);
  });
});

describe("RESET-23: which key it asks with", () => {
  it("the narrow tap-link key when one is set, never the old key", async () => {
    const saved = process.env.TAP_LINK_API_KEY;
    process.env.TAP_LINK_API_KEY = "tap-link-key-for-this-test";
    try {
      const fetchMock = answer(200, { tokenId: "65", lastOpenedAt: AT });
      vi.stubGlobal("fetch", fetchMock);

      expect(await fetchLastTap("65", TAG)).toEqual({ kind: "at", at: new Date(AT) });

      const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect((init.headers as Record<string, string>).authorization).toBe(
        "Bearer tap-link-key-for-this-test",
      );
      expect(JSON.stringify(fetchMock.mock.calls)).not.toContain(KEY);
    } finally {
      if (saved === undefined) delete process.env.TAP_LINK_API_KEY;
      else process.env.TAP_LINK_API_KEY = saved;
    }
  });
});
