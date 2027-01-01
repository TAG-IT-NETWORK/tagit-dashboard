import { beforeEach, describe, expect, it, vi } from "vitest";

// The registry, the item's record and the tap record, each replaced by
// something the test controls.
const chain = vi.hoisted(() => ({
  getBlock: vi.fn(),
  getAsset: vi.fn(),
  getTagByToken: vi.fn(),
  getTokenByTag: vi.fn(),
  getMetadataHash: vi.fn(),
}));
vi.mock("@/lib/contract.server", () => ({
  getPublicClient: () => ({ getBlock: chain.getBlock }),
  getAsset: chain.getAsset,
  getTagByToken: chain.getTagByToken,
  getTokenByTag: chain.getTokenByTag,
  getMetadataHash: chain.getMetadataHash,
}));

const record = vi.hoisted(() => ({ loadProduct: vi.fn() }));
vi.mock("@/lib/dpp", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/dpp")>()),
  loadProduct: record.loadProduct,
}));

const taps = vi.hoisted(() => ({ fetchLastTap: vi.fn() }));
vi.mock("@/lib/last-tap", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/last-tap")>()),
  fetchLastTap: taps.fetchLastTap,
}));

const history = vi.hoisted(() => ({ getLifecycleHistory: vi.fn() }));
vi.mock("@/lib/lifecycle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/lifecycle")>()),
  getLifecycleHistory: history.getLifecycleHistory,
}));

import { GET as assetRoute } from "@/app/api/asset/[tokenId]/route";
import { SERVER_INSTRUCTIONS } from "@/lib/mcp/protocol";
import { TOOLS, callTool, summarise } from "@/lib/mcp/tools";
import {
  API_VERSION,
  TAP_AGE_STEP_SECONDS,
  VERDICT_DEGRADED_SECONDS,
  VERDICT_FRESH_SECONDS,
  VERDICT_LIFETIME_SECONDS,
  VERDICT_STALE_SECONDS,
  addressCommitment,
  buildVerdict,
  readRecord,
  type PublicVerdict,
} from "@/lib/verdict";

/**
 * RESET-19 (SEC-RESET-002 finding F3): the public item answer.
 *
 * Before: `authentic` was true for an item that was only minted, with no tag
 * on it, and the answer said nothing about a tag or a tap. Now the answer is in
 * two parts (the record, and a real tap of the tag), says whether a tag is
 * bound and how long ago it was last tapped, and says when it was made and
 * when it expires. These tests pin the five cases the task names, plus the
 * rule that the old fields keep their names and values.
 */

const OWNER = "0x00000000000000000000000000000000000000A1";
const NO_TAG = `0x${"00".repeat(32)}`;
const A_TAG = `0x${"c1".repeat(32)}`;
const BLOCK = { number: 123_456n, hash: `0x${"ab".repeat(32)}` };
const NOW = new Date("2026-12-03T12:00:00.000Z");
const now = () => NOW;

const secondsAgo = (seconds: number) => ({
  kind: "at" as const,
  at: new Date(NOW.getTime() - seconds * 1000),
});

function item(state: number, owner: string = OWNER) {
  chain.getAsset.mockResolvedValue({
    owner,
    timestamp: 1_760_000_000n,
    state,
    flags: 0,
    reserved: 0,
  });
}

async function verdictOf(tokenId: unknown = "65"): Promise<PublicVerdict> {
  const result = await buildVerdict(tokenId, { now });
  if (!result.ok) throw new Error(`expected a verdict, got ${result.code}`);
  return result.body;
}

beforeEach(() => {
  chain.getBlock.mockReset().mockResolvedValue(BLOCK);
  chain.getAsset.mockReset();
  chain.getTagByToken.mockReset().mockResolvedValue(A_TAG);
  record.loadProduct.mockReset().mockResolvedValue({ name: "Renewal Cream", brand: "TAG IT Demo" });
  taps.fetchLastTap.mockReset().mockResolvedValue({ kind: "never" });
  history.getLifecycleHistory.mockReset().mockResolvedValue({
    available: true,
    events: [],
    scan: { requests: 1, from_block: 1, to_block: 2 },
  });
  item(4);
});

describe("the five cases", () => {
  it("minted, no tag bound: the record is not verified, the physical half is unknown", async () => {
    item(1);
    chain.getTagByToken.mockResolvedValue(NO_TAG);

    const body = await verdictOf("18");

    expect(body).toMatchObject({
      token_id: "18",
      state: "MINTED",
      state_code: 1,
      authentic: false,
      record_status: "unknown",
      physical_verification: "unknown",
      chip_bound: false,
      last_verified_age_seconds: null,
    });
    // An item without a tag cannot have been tapped: the tap record is not asked.
    expect(taps.fetchLastTap).not.toHaveBeenCalled();
  });

  it("a tag bound, never tapped: the record can be verified, the physical half stays unknown", async () => {
    item(3);
    taps.fetchLastTap.mockResolvedValue({ kind: "never" });

    const body = await verdictOf();

    expect(body).toMatchObject({
      state: "ACTIVATED",
      authentic: true,
      record_status: "verified",
      physical_verification: "unknown",
      chip_bound: true,
      last_verified_age_seconds: null,
    });
    // Asked about the item AND the tag the registry has bound to it.
    expect(taps.fetchLastTap).toHaveBeenCalledExactlyOnceWith("65", A_TAG);
  });

  it("tapped two hours ago: both halves verified, and the age in seconds", async () => {
    item(4);
    taps.fetchLastTap.mockResolvedValue(secondsAgo(7_200));

    const body = await verdictOf();

    expect(body).toMatchObject({
      state: "CLAIMED",
      authentic: true,
      record_status: "verified",
      physical_verification: "verified",
      chip_bound: true,
      last_verified_age_seconds: 7_200,
    });
  });

  it("last tapped three days ago: stale", async () => {
    taps.fetchLastTap.mockResolvedValue(secondsAgo(3 * 86_400));

    const body = await verdictOf();

    expect(body).toMatchObject({
      authentic: true,
      record_status: "verified",
      physical_verification: "stale",
      chip_bound: true,
      last_verified_age_seconds: 259_200,
    });
  });

  it("flagged, tapped ten minutes ago: the record failed, whatever the tap says", async () => {
    item(5);
    taps.fetchLastTap.mockResolvedValue(secondsAgo(600));

    const body = await verdictOf();

    expect(body).toMatchObject({
      state: "FLAGGED",
      state_code: 5,
      flagged: true,
      authentic: false,
      record_status: "failed",
      // A tap of the tag was seen. That is a fact about the tag, and it does
      // not rescue the record.
      physical_verification: "verified",
      chip_bound: true,
      last_verified_age_seconds: 600,
    });
  });
});

describe("the record half", () => {
  it.each([
    [1, "MINTED", false, "unknown"],
    [2, "BOUND", false, "unknown"],
    [3, "ACTIVATED", true, "verified"],
    [4, "CLAIMED", true, "verified"],
    [5, "FLAGGED", false, "failed"],
    [6, "RECYCLED", false, "failed"],
  ] as const)("state %i (%s): authentic %s, record %s", async (state, name, authentic, status) => {
    item(state);

    const body = await verdictOf();

    expect(body.state).toBe(name);
    expect(body.authentic).toBe(authentic);
    expect(body.record_status).toBe(status);
    // The old field and the new one are the same fact.
    expect(body.authentic).toBe(body.record_status === "verified");
  });

  it("a bound item that is not released is not authentic, even with a fresh tap", async () => {
    item(2);
    taps.fetchLastTap.mockResolvedValue(secondsAgo(30));

    const body = await verdictOf();

    expect(body).toMatchObject({
      authentic: false,
      record_status: "unknown",
      physical_verification: "verified",
      chip_bound: true,
    });
  });

  it("retired: failed, and not flagged", async () => {
    item(6);

    expect(await verdictOf()).toMatchObject({
      authentic: false,
      flagged: false,
      record_status: "failed",
    });
  });
});

describe("the physical half", () => {
  it.each([
    [0, 0, "verified"],
    [59, 0, "verified"],
    [60, 60, "verified"],
    [119, 60, "verified"],
    [3_601, 3_600, "verified"],
    [86_400, 86_400, "verified"],
    [86_459, 86_400, "verified"],
    [86_460, 86_460, "stale"],
    [90_000, 90_000, "stale"],
  ] as const)(
    "a link opened %i seconds ago reads as %i, and is %s",
    async (seconds, shown, status) => {
      taps.fetchLastTap.mockResolvedValue(secondsAgo(seconds));

      const body = await verdictOf();

      expect(body.last_verified_age_seconds).toBe(shown);
      expect(body.physical_verification).toBe(status);
    },
  );

  it("the age is given in whole minutes, never to the second", async () => {
    expect(TAP_AGE_STEP_SECONDS).toBe(60);
    for (const seconds of [1, 61, 3_599, 7_201, 123_457]) {
      taps.fetchLastTap.mockResolvedValue(secondsAgo(seconds));
      const age = (await verdictOf()).last_verified_age_seconds;
      expect(age! % 60).toBe(0);
      expect(age).toBe(seconds - (seconds % 60));
    }
  });

  it("the tap record cannot be read: unknown, no age, and the answer is still given", async () => {
    taps.fetchLastTap.mockResolvedValue({ kind: "unavailable" });

    const body = await verdictOf();

    expect(body).toMatchObject({
      authentic: true,
      record_status: "verified",
      physical_verification: "unknown",
      chip_bound: true,
      last_verified_age_seconds: null,
    });
  });

  it("no tag bound never reads as physically verified, even if a tap time were on record", async () => {
    chain.getTagByToken.mockResolvedValue(NO_TAG);
    taps.fetchLastTap.mockResolvedValue(secondsAgo(5));

    const body = await verdictOf();

    expect(body.chip_bound).toBe(false);
    expect(body.physical_verification).toBe("unknown");
    expect(body.last_verified_age_seconds).toBeNull();
    expect(taps.fetchLastTap).not.toHaveBeenCalled();
  });

  it.each([
    [3, "ACTIVATED"],
    [4, "CLAIMED"],
  ] as const)(
    "a released state with NO tag bound (state %i, %s) is not authentic: the registry does not allow it today, and the answer does not rely on that",
    async (state, _name) => {
      item(state);
      chain.getTagByToken.mockResolvedValue(NO_TAG);

      const body = await verdictOf();

      expect(body.chip_bound).toBe(false);
      expect(body.authentic).toBe(false);
      // The record's own state is still reported as it is.
      expect(body.record_status).toBe("verified");
      expect(body.physical_verification).toBe("unknown");
      // The record-only read used by check_flagged gives the same `authentic`.
      const record = await readRecord("65");
      expect(record).toMatchObject({ ok: true, authentic: false, chipBound: false });
    },
  );

  it("a tap time a little in the future (two clocks) is an age of zero, not a negative one", async () => {
    taps.fetchLastTap.mockResolvedValue({ kind: "at", at: new Date(NOW.getTime() + 4_000) });

    const body = await verdictOf();

    expect(body.last_verified_age_seconds).toBe(0);
    expect(body.physical_verification).toBe("verified");
  });

  it.each([["five minutes", 5 * 60_000, 0, "verified"]] as const)(
    "a time %s ahead is still read as just now",
    async (_name, aheadMs, age, status) => {
      taps.fetchLastTap.mockResolvedValue({ kind: "at", at: new Date(NOW.getTime() + aheadMs) });

      const body = await verdictOf();

      expect(body.last_verified_age_seconds).toBe(age);
      expect(body.physical_verification).toBe(status);
    },
  );

  it.each([
    ["five minutes and a second", 5 * 60_000 + 1_000],
    ["a day", 86_400_000],
    ["a year", 365 * 86_400_000],
  ])(
    "a time %s in the future is not a time: unknown, never 'tapped just now'",
    async (_name, aheadMs) => {
      taps.fetchLastTap.mockResolvedValue({ kind: "at", at: new Date(NOW.getTime() + aheadMs) });

      const result = await buildVerdict("65", { now });

      if (!result.ok) throw new Error("expected a verdict");
      expect(result.body.last_verified_age_seconds).toBeNull();
      expect(result.body.physical_verification).toBe("unknown");
      // And it is treated like a failed read: not kept in a cache.
      expect(result.cache).toEqual({ freshSeconds: VERDICT_DEGRADED_SECONDS, staleSeconds: 0 });
    },
  );
});

describe("when the answer was made, and when it expires", () => {
  it("issued now, expires six minutes later", async () => {
    const body = await verdictOf();

    expect(body.issued_at).toBe("2026-12-03T12:00:00.000Z");
    expect(body.expires_at).toBe("2026-12-03T12:06:00.000Z");
    expect(VERDICT_LIFETIME_SECONDS).toBe(360);
    expect(VERDICT_FRESH_SECONDS + VERDICT_STALE_SECONDS).toBe(VERDICT_LIFETIME_SECONDS);
  });

  it("uses the real clock when none is given", async () => {
    const before = Date.now();
    const result = await buildVerdict("65");
    const after = Date.now();

    if (!result.ok) throw new Error("expected a verdict");
    const issued = Date.parse(result.body.issued_at);
    expect(issued).toBeGreaterThanOrEqual(before);
    expect(issued).toBeLessThanOrEqual(after);
    expect(Date.parse(result.body.expires_at) - issued).toBe(360_000);
  });

  it("the route's cache header allows exactly the lifetime the body states", async () => {
    const res = await assetRoute(new Request("https://verify.tagit.network/api/asset/65"), {
      params: Promise.resolve({ tokenId: "65" }),
    });
    const body = (await res.json()) as PublicVerdict;

    expect(res.status).toBe(200);
    const header = res.headers.get("cache-control") ?? "";
    expect(header).toBe("public, s-maxage=60, stale-while-revalidate=300");
    const [, fresh, stale] = header.match(/s-maxage=(\d+), stale-while-revalidate=(\d+)/) ?? [];
    const lifetimeMs = (Number(fresh) + Number(stale)) * 1000;
    expect(Date.parse(body.expires_at) - Date.parse(body.issued_at)).toBe(lifetimeMs);
  });

  it("the tap log cannot be read: the answer lives five seconds, in the header and in the body", async () => {
    taps.fetchLastTap.mockResolvedValue({ kind: "unavailable" });

    const res = await assetRoute(new Request("https://verify.tagit.network/api/asset/65"), {
      params: Promise.resolve({ tokenId: "65" }),
    });
    const body = (await res.json()) as PublicVerdict;

    expect(res.status).toBe(200);
    expect(VERDICT_DEGRADED_SECONDS).toBe(5);
    // No stale window: a shared cache must come back for a new answer.
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=5");
    expect(Date.parse(body.expires_at) - Date.parse(body.issued_at)).toBe(5_000);
    // The record half is unaffected and still given.
    expect(body).toMatchObject({
      authentic: true,
      record_status: "verified",
      physical_verification: "unknown",
      last_verified_age_seconds: null,
    });
  });

  it.each([
    ["never tapped", { kind: "never" as const }],
    ["tapped an hour ago", { kind: "at" as const, at: new Date(NOW.getTime() - 3_600_000) }],
  ])("an answer that DID read the tap log (%s) keeps the full six minutes", async (_name, tap) => {
    taps.fetchLastTap.mockResolvedValue(tap);

    const result = await buildVerdict("65", { now });

    if (!result.ok) throw new Error("expected a verdict");
    expect(result.cache).toEqual({ freshSeconds: 60, staleSeconds: 300 });
    expect(Date.parse(result.body.expires_at) - Date.parse(result.body.issued_at)).toBe(360_000);
  });

  it("an item with no tag is not a failed read: full lifetime", async () => {
    item(1);
    chain.getTagByToken.mockResolvedValue(NO_TAG);

    const result = await buildVerdict("18", { now });

    if (!result.ok) throw new Error("expected a verdict");
    expect(result.cache).toEqual({ freshSeconds: 60, staleSeconds: 300 });
  });

  it("an error is never stored and carries the same version", async () => {
    chain.getAsset.mockResolvedValue({
      owner: OWNER,
      timestamp: 0n,
      state: 0,
      flags: 0,
      reserved: 0,
    });

    const res = await assetRoute(new Request("https://verify.tagit.network/api/asset/999"), {
      params: Promise.resolve({ tokenId: "999" }),
    });

    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toEqual({
      version: API_VERSION,
      error: { code: "ASSET_NOT_FOUND", message: "no on-chain record for this token id" },
    });
  });
});

describe("the shape: old fields kept, six added, nothing about a person", () => {
  const OLD = [
    "version",
    "token_id",
    "authentic",
    "state",
    "state_code",
    "flagged",
    "owner_commitment",
    "chainRef",
    "untrusted",
    "network",
    "audit_status",
    "production_ready",
  ];
  const ADDED = [
    "record_status",
    "physical_verification",
    "chip_bound",
    "last_verified_age_seconds",
    "issued_at",
    "expires_at",
  ];

  it("has exactly the twelve old keys and the six new ones", async () => {
    const body = await verdictOf();

    expect(Object.keys(body).sort()).toEqual([...OLD, ...ADDED].sort());
  });

  it("is version 2, because `authentic` changed meaning", async () => {
    expect(API_VERSION).toBe("2");
    expect((await verdictOf()).version).toBe("2");
  });

  it("the old fields other than `authentic` say what they said before", async () => {
    taps.fetchLastTap.mockResolvedValue(secondsAgo(60));

    const body = await verdictOf();

    expect(body).toMatchObject({
      token_id: "65",
      state: "CLAIMED",
      state_code: 4,
      flagged: false,
      owner_commitment: addressCommitment(65n, OWNER),
      chainRef: {
        chain_id: 84532,
        token_id: "65",
        block_number: 123_456,
        block_hash: BLOCK.hash,
      },
      network: "base-sepolia",
      audit_status: "unaudited",
      production_ready: false,
    });
    expect(body.untrusted).toMatchObject({ name: "Renewal Cream", brand: "TAG IT Demo" });
  });

  it("names no owner, device, place or person anywhere in the answer", async () => {
    taps.fetchLastTap.mockResolvedValue(secondsAgo(60));

    const body = await verdictOf();
    const text = JSON.stringify(body).toLowerCase();

    expect(text).not.toContain(OWNER.slice(2).toLowerCase());
    // Whole words of the key names ("chip_bound" is the words chip and bound).
    const words = Object.keys(body).flatMap((key) => key.toLowerCase().split("_"));
    for (const word of [
      "device",
      "country",
      "region",
      "city",
      "location",
      "visitor",
      "ip",
      "wallet",
      "address",
      "who",
      "where",
    ]) {
      expect(words).not.toContain(word);
    }
    // The tag's own id is not given either: only whether one is bound.
    expect(text).not.toContain(A_TAG.slice(2));
  });

  it("each status is one of the four words", async () => {
    const words = ["verified", "failed", "unknown", "stale"];
    for (const state of [1, 2, 3, 4, 5, 6, 7]) {
      for (const tap of [
        { kind: "never" as const },
        { kind: "unavailable" as const },
        secondsAgo(5),
        secondsAgo(10 ** 7),
      ]) {
        item(state);
        taps.fetchLastTap.mockResolvedValue(tap);
        const body = await verdictOf();
        expect(words).toContain(body.record_status);
        expect(words).toContain(body.physical_verification);
      }
    }
  });
});

describe("reading the registry", () => {
  it("reads the record and the tag at the same pinned block", async () => {
    await verdictOf();

    expect(chain.getAsset).toHaveBeenCalledExactlyOnceWith(65n, BLOCK.number);
    expect(chain.getTagByToken).toHaveBeenCalledExactlyOnceWith(65n, BLOCK.number);
  });

  it("the tag cannot be read: no verdict is invented (502)", async () => {
    chain.getTagByToken.mockRejectedValue(new Error("rpc down"));

    const result = await buildVerdict("65", { now });

    expect(result).toMatchObject({ ok: false, status: 502, code: "CHAIN_UNAVAILABLE" });
    expect(taps.fetchLastTap).not.toHaveBeenCalled();
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["an empty value", "0x"],
    ["a short value", "0x1234"],
    ["a number", 0n],
    ["32 bytes that are not hex", `0x${"zz".repeat(32)}`],
  ])("a tag answer of %s is not an answer: 502, never 'not bound'", async (_name, tag) => {
    chain.getTagByToken.mockResolvedValue(tag);

    const result = await buildVerdict("65", { now });

    expect(result).toMatchObject({ ok: false, status: 502, code: "CHAIN_UNAVAILABLE" });
  });

  it("an item the registry does not have: 404, and nothing is asked about taps", async () => {
    item(0);

    const result = await buildVerdict("999", { now });

    expect(result).toMatchObject({ ok: false, status: 404, code: "ASSET_NOT_FOUND" });
    expect(taps.fetchLastTap).not.toHaveBeenCalled();
  });

  it("a bad item number: 400, and the registry is not read", async () => {
    const result = await buildVerdict("65; drop", { now });

    expect(result).toMatchObject({ ok: false, status: 400, code: "INVALID_TOKEN_ID" });
    expect(chain.getBlock).not.toHaveBeenCalled();
  });

  it("the product record failing does not fail the verdict", async () => {
    record.loadProduct.mockRejectedValue(new Error("record store down"));
    taps.fetchLastTap.mockResolvedValue(secondsAgo(60));

    const body = await verdictOf();

    expect(body.record_status).toBe("verified");
    expect(body.physical_verification).toBe("verified");
  });
});

describe("the agent tools give the same answer", () => {
  it("verify_asset returns the builder's body, new fields and all", async () => {
    taps.fetchLastTap.mockResolvedValue(secondsAgo(7_200));
    // The tool reads the real clock; hold it still so both answers are made at one moment.
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    try {
      const tool = await callTool("verify_asset", { token_id: "65" });
      const direct = await verdictOf();

      expect(tool.isError).toBe(false);
      expect(tool.structured).toEqual(direct);
      expect(tool.structured).toMatchObject({
        physical_verification: "verified",
        last_verified_age_seconds: 7_200,
        issued_at: NOW.toISOString(),
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("its one-line summary names both halves and says a past tap is not presence", async () => {
    item(1);
    chain.getTagByToken.mockResolvedValue(NO_TAG);

    const result = await callTool("verify_asset", { token_id: "18" });
    const text = summarise("verify_asset", result);

    // The data the sentence is made from: what this test pinned as
    // field=value pairs in the sentence itself, before it was plain words.
    expect(result.structured).toMatchObject({
      record_status: "unknown",
      physical_verification: "unknown",
      chip_bound: false,
      authentic: false,
    });

    // Both halves, in words a person would use (2027-01: a model repeats this
    // line to a person, and the field=value row it used to be read as jargon).
    // The record half: not released yet, which is record_status "unknown".
    expect(text).toContain("the record from the registry shows it is registered, not released");
    // chip_bound false, and the tap half with its source: with no tag bound
    // the tap log is not asked, which is physical_verification "unknown".
    expect(text).toContain("No tag is bound to it, so TAG IT's own tap log has nothing for it.");
    expect(text).toContain("not proof of physical presence");
    // `authentic` stays in the data and is not printed here: beside a product
    // name the word reads as a claim about the product.
    expect(text).not.toMatch(/authentic/i);
  });

  it("check_flagged still returns authentic beside the flag, under the new rule", async () => {
    item(2);

    const tool = await callTool("check_flagged", { token_id: "65" });

    expect(tool.structured).toMatchObject({
      version: "2",
      flagged: false,
      state: "BOUND",
      state_code: 2,
      authentic: false,
    });
  });

  it("check_flagged and get_lifecycle_history read the registry only: no product text, no tap log", async () => {
    item(5);

    const flagged = await callTool("check_flagged", { token_id: "65" });
    const timeline = await callTool("get_lifecycle_history", { token_id: "65" });

    expect(flagged.structured).toMatchObject({ flagged: true, state: "FLAGGED", authentic: false });
    expect(timeline.isError).toBe(false);
    expect(timeline.structured).toMatchObject({ token_id: "65", available: true });
    expect(taps.fetchLastTap).not.toHaveBeenCalled();
    expect(record.loadProduct).not.toHaveBeenCalled();
    // The timeline is pinned to the block the record was read at.
    expect(history.getLifecycleHistory).toHaveBeenCalledExactlyOnceWith(65n, BLOCK.number);
  });

  it("the record-only tools answer the same errors as the verdict", async () => {
    item(0);
    for (const name of ["check_flagged", "get_lifecycle_history", "verify_asset"]) {
      const result = await callTool(name, { token_id: "999" });
      expect(result.isError).toBe(true);
      expect(result.structured).toMatchObject({ error: { code: "ASSET_NOT_FOUND" } });
    }
    for (const name of ["check_flagged", "get_lifecycle_history", "verify_asset"]) {
      const result = await callTool(name, { token_id: "not a number" });
      expect(result.structured).toMatchObject({ error: { code: "INVALID_TOKEN_ID" } });
    }
  });

  it("the texts an agent reads name both halves and keep the limits", () => {
    const description = TOOLS.find((tool) => tool.name === "verify_asset")?.description ?? "";

    for (const text of [description, SERVER_INSTRUCTIONS]) {
      expect(text).toContain("record_status");
      expect(text).toContain("physical_verification");
      // A past tap is not presence, and `authentic` is about the record only.
      expect(text).toMatch(/PAST tap/);
      expect(text).toMatch(/not evidence that anyone\s+physically held/i);
    }
    expect(description).toContain("chip_bound");
    expect(description).toContain("last_verified_age_seconds");
    expect(description).toContain("expires_at");
    expect(description).toMatch(/never who tapped or where/);
    for (const text of [description, SERVER_INSTRUCTIONS]) {
      // Where the tap time comes from, and what it is NOT.
      expect(text).toMatch(/TAG IT's own tap log/);
      expect(text).toMatch(/tap link/);
      expect(text).toMatch(/read\s+earlier than its\s+link was opened/);
      expect(text).toMatch(/(nothing|anything) about the product itself/);
    }
    // The description no longer calls the whole answer on-chain or byte-identical.
    expect(description).not.toMatch(/byte-identical/i);
    expect(description).not.toMatch(/canonical on-chain/i);
    expect(description).toMatch(/NOT on the chain/);
    // Never the claims the company does not make: a tag does not prove the product.
    for (const text of [description, SERVER_INSTRUCTIONS]) {
      expect(text).not.toMatch(/genuine/i);
      expect(text).not.toMatch(/guarantee/i);
      expect(text).not.toMatch(/proves?\b/i);
      expect(text).not.toMatch(/physically verified (item|product|asset)/i);
      expect(text).not.toMatch(
        /(item|product|asset) (is|was) (physically )?(present|verified|seen)/i,
      );
      // "proof" only ever as something this is NOT.
      for (const match of text.matchAll(/.{0,40}\bproof\b/gi)) {
        expect(match[0]).toMatch(/not|never|as/i);
      }
    }
  });

  it("the one-line summary says where each part comes from and that it is not about the product", async () => {
    taps.fetchLastTap.mockResolvedValue(secondsAgo(120));

    const text = summarise("verify_asset", await callTool("verify_asset", { token_id: "65" }));

    expect(text).toContain("from the registry");
    expect(text).toContain("tap log");
    expect(text).toContain("says nothing about the product itself");
  });
});
