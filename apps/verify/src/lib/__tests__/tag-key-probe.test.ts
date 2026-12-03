import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { verifySunUrl } from "../sdm";
import { readTagKeyAnswer, tagKeyProbeUrl, tagKeyState } from "../tag-key-probe";

/**
 * RESET-23: does the API server hold the same tag key as this server? Asked
 * by the keep-warm run with a tap this server makes itself, for a tag id no
 * real tag has.
 */

/** A test-only tag key (sequential bytes). Never a real tag key. */
const TAG_KEY = "000102030405060708090a0b0c0d0e0f";
const OLD = "old-key-for-this-test";
const NARROW = "tap-link-key-for-this-test";

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  vi.stubEnv("SDM_MASTER_KEY", TAG_KEY);
  vi.stubEnv("SERVICES_API_KEY", OLD);
  vi.stubEnv("TAP_LINK_API_KEY", "");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("what it sends", () => {
  it("one POST with a tap made with THIS server's tag key, for a tag id no real tag has", async () => {
    fetchMock.mockResolvedValue(json({ ok: true, tagKey: "same" }));

    expect(await tagKeyState()).toBe("same");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(tagKeyProbeUrl());
    expect(url).toMatch(/\/api\/v1\/tap-links\/ready$/);
    expect(init.method).toBe("POST");
    expect(init.cache).toBe("no-store");
    const sent = JSON.parse(init.body as string) as { picc: string; cmac: string };
    expect(Object.keys(sent).sort()).toEqual(["cmac", "picc"]);
    // It IS a tap under this key: the same check this server runs on real taps accepts it…
    const check = verifySunUrl(sent.picc, sent.cmac, Buffer.from(TAG_KEY, "hex"));
    expect(check).toEqual({ valid: true, uid: "00000000000000", counter: 0 });
    // …and under any other key it is not.
    expect(verifySunUrl(sent.picc, sent.cmac, Buffer.alloc(16, 0xff)).valid).toBe(false);
  });

  it("asks with the narrow tap-link key when one is set, else with the old key; never sends the tag key", async () => {
    fetchMock.mockResolvedValue(json({ ok: true, tagKey: "same" }));

    await tagKeyState();
    vi.stubEnv("TAP_LINK_API_KEY", NARROW);
    await tagKeyState();

    const headers = fetchMock.mock.calls.map(
      ([, init]) => (init as RequestInit).headers as Record<string, string>,
    );
    expect(headers[0]!.authorization).toBe(`Bearer ${OLD}`);
    expect(headers[1]!.authorization).toBe(`Bearer ${NARROW}`);
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain(TAG_KEY);
  });

  it.each([
    ["this server has no tag key", "SDM_MASTER_KEY"],
    ["this server has no key for the API server", "SERVICES_API_KEY"],
  ])("asks nothing when %s", async (_name, setting) => {
    vi.stubEnv(setting, "");

    expect(await tagKeyState()).toBe("unknown");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("what it reads", () => {
  it.each(["same", "different", "missing"] as const)("%s", async (tagKey) => {
    fetchMock.mockResolvedValue(json({ ok: true, tagKey }));
    expect(await tagKeyState()).toBe(tagKey);
  });

  it.each([
    ["an API server from before this route", () => json({ error: "NOT_FOUND" }, 404)],
    ["a refused key", () => json({ error: "PLATFORM_ONLY" }, 403)],
    ["a server error", () => json({ error: "INTERNAL_ERROR" }, 500)],
    ["an answer that is not JSON", () => new Response("<html>", { status: 200 })],
    ["an answer without ok", () => json({ tagKey: "same" })],
    ["an answer with another word", () => json({ ok: true, tagKey: "yes" })],
    ["the old ready answer", () => json({ ok: true })],
  ])("%s is 'unknown', never 'same'", async (_name, response) => {
    fetchMock.mockResolvedValue(response());
    expect(await tagKeyState()).toBe("unknown");
  });

  it("a request that fails or times out is 'unknown', and it never rejects", async () => {
    fetchMock.mockRejectedValue(new Error("network"));
    expect(await tagKeyState()).toBe("unknown");
    fetchMock.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    expect(await tagKeyState()).toBe("unknown");
  });

  it("reads strictly", () => {
    expect(readTagKeyAnswer(null)).toBe("unknown");
    expect(readTagKeyAnswer("same")).toBe("unknown");
    expect(readTagKeyAnswer({ ok: "true", tagKey: "same" })).toBe("unknown");
    expect(readTagKeyAnswer({ ok: true, tagKey: "same", extra: 1 })).toBe("same");
  });
});
