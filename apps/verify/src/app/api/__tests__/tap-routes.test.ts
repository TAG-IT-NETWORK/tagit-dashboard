import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The chain reads, the one-time link store and the item record, each replaced
// by something the test controls.
const chain = vi.hoisted(() => ({
  getTokenByTag: vi.fn(),
  getAsset: vi.fn(),
  getMetadataHash: vi.fn(),
}));
vi.mock("@/lib/contract.server", () => chain);

const store = vi.hoisted(() => ({ openTapLink: vi.fn() }));
vi.mock("@/lib/tap-link", () => store);

const record = vi.hoisted(() => ({ loadProduct: vi.fn() }));
vi.mock("@/lib/dpp", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/dpp")>()),
  loadProduct: record.loadProduct,
}));

import { GET as dpp } from "@/app/api/dpp/[...segments]/route";
import { GET as verify } from "@/app/api/verify/route";
import { encodeAbiParameters, keccak256, parseAbiParameters } from "viem";

import { APP_DEVICE_HEADER, appDeviceOf } from "@/lib/app-device";
import { TAP_STATES } from "@/lib/consumer-copy";
import { CONTRACT_ADDRESS, uidToTagHash } from "@/lib/contract";
import { CHAIN_ID } from "@/lib/dpp";
import { addressCommitment } from "@/lib/verdict";
import { mintSunUrl } from "@/lib/sdm";
import { TAP_DEVICE_HEADER, newTapDeviceId } from "@/lib/tap-device-cookie";

/**
 * TAP-T10: the two JSON tap routes. /api/verify is what the TAG IT app calls;
 * /api/dpp is the machine-readable passport. A tap link answers on them once,
 * exactly as it does on the pages, and a used link is never "verified".
 */

/** A test-only tag key (sequential bytes). Never a real tag key. */
const TEST_TAG_KEY_HEX = "000102030405060708090a0b0c0d0e0f";
const UID = "04A1B2C3D4E5F6";
const OWNER = "0x00000000000000000000000000000000000000A1";
const ASSET = { owner: OWNER, timestamp: 1_760_000_000n, state: 4, flags: 0, reserved: 0 };
const PRODUCT = { name: "Renewal Cream", brand: "TAG IT Demo", image: null, sku: "TD-RC-50" };
const USED = `${TAP_STATES.linkUsed.headline}. ${TAP_STATES.linkUsed.line}.`;

function tapQuery(counter = 42): string {
  const url = new URL(
    mintSunUrl(
      "https://verify.example/sun",
      Buffer.from(TEST_TAG_KEY_HEX, "hex"),
      Buffer.from(UID, "hex"),
      counter,
    ),
  );
  return url.search;
}

/** The tag's own two values in a tap address, as the link store is given them (RESET-23). */
function rawOf(query: string): { picc: string; cmac: string } {
  const params = new URLSearchParams(query);
  return { picc: params.get("picc")!, cmac: params.get("cmac")! };
}

const callVerify = (query = tapQuery(), headers: Record<string, string> = {}) =>
  verify(new Request(`https://verify.tagit.network/api/verify${query}`, { headers }));

const callDpp = (query = tapQuery(), headers: Record<string, string> = {}, path = "token/58") =>
  dpp(new Request(`https://verify.tagit.network/api/dpp/${path}${query}`, { headers }), {
    params: Promise.resolve({ segments: path.split("/") }),
  });

let savedKey: string | undefined;

beforeEach(() => {
  savedKey = process.env.SDM_MASTER_KEY;
  process.env.SDM_MASTER_KEY = TEST_TAG_KEY_HEX;
  chain.getTokenByTag.mockReset().mockResolvedValue(58n);
  chain.getAsset.mockReset().mockResolvedValue(ASSET);
  chain.getMetadataHash.mockReset().mockResolvedValue(null);
  store.openTapLink.mockReset().mockResolvedValue({ kind: "fresh" });
  record.loadProduct.mockReset().mockResolvedValue(PRODUCT);
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  if (savedKey === undefined) delete process.env.SDM_MASTER_KEY;
  else process.env.SDM_MASTER_KEY = savedKey;
  vi.restoreAllMocks();
});

describe("GET /api/verify — the app's check", () => {
  it("a fresh link: verified, with the product, and marked fresh", async () => {
    const res = await callVerify();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      verified: true,
      bound: true,
      uid: UID,
      tapCounter: 42,
      tapLink: "fresh",
      asset: { tokenId: "58", stateCode: 4, name: "Renewal Cream" },
    });
  });

  it("keeps every field the app already reads, plus tapLink and the two halves of the verdict", async () => {
    const body = await (await callVerify()).json();
    expect(Object.keys(body).sort()).toEqual(
      [
        "asset",
        "bound",
        "chain",
        "metadataHash",
        "physicalVerification",
        "recordStatus",
        "tapCounter",
        "tapLink",
        "uid",
        "verified",
      ].sort(),
    );
  });

  it("the same device again: the same answer, marked again", async () => {
    store.openTapLink.mockResolvedValue({ kind: "again", secondsAgo: 185 });

    const body = await (await callVerify()).json();

    expect(body).toMatchObject({ verified: true, tapLink: "again", asset: { tokenId: "58" } });
  });

  it("a used link: not verified, no product, and the reason in plain words", async () => {
    store.openTapLink.mockResolvedValue({ kind: "used" });

    const res = await callVerify();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      verified: false,
      bound: true,
      uid: UID,
      tapCounter: 42,
      reason: USED,
      tapLink: "used",
      chain: { id: 84532, name: "Base Sepolia" },
      // A real tag and an old link: nothing is said about the item.
      recordStatus: "unknown",
      physicalVerification: "stale",
    });
    expect(body).not.toHaveProperty("asset");
    expect(JSON.stringify(body)).not.toContain(OWNER);
    expect(JSON.stringify(body)).not.toContain("Renewal Cream");
    // the item's record is never asked for
    expect(record.loadProduct).not.toHaveBeenCalled();
  });

  it("a store that does not answer: 503, not verified, no product", async () => {
    store.openTapLink.mockResolvedValue({ kind: "unavailable" });

    const res = await callVerify();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.verified).toBe(false);
    expect(body.error).toBe(`${TAP_STATES.ourSide.headline}. ${TAP_STATES.ourSide.line}.`);
    expect(body).not.toHaveProperty("asset");
    expect(body).not.toHaveProperty("tapLink");
    expect(record.loadProduct).not.toHaveBeenCalled();
  });

  it("tells the store which device is asking: a hash of the id, never the id", async () => {
    const id = newTapDeviceId();

    await callVerify(tapQuery(7), { [TAP_DEVICE_HEADER]: id });

    expect(store.openTapLink).toHaveBeenCalledExactlyOnceWith({
      tagHash: uidToTagHash(UID),
      tokenId: "58",
      counter: 7,
      device: createHash("sha256").update(id).digest("hex"),
      raw: rawOf(tapQuery(7)),
    });
  });

  it("passes on the caller's country, and nothing else about where they are", async () => {
    await callVerify(tapQuery(8), {
      "x-vercel-ip-country": "fr",
      "x-forwarded-for": "203.0.113.9",
    });

    expect(store.openTapLink).toHaveBeenCalledExactlyOnceWith({
      tagHash: uidToTagHash(UID),
      tokenId: "58",
      counter: 8,
      device: null,
      raw: rawOf(tapQuery(8)),
      country: "FR",
    });
    expect(JSON.stringify(store.openTapLink.mock.calls)).not.toContain("203.0.113.9");
  });

  it("the app names its own phone: the store is told that one, under the app's label, and not the cookie's", async () => {
    const id = newTapDeviceId();
    const sent = "1".repeat(64);
    const res = await callVerify(tapQuery(), {
      [TAP_DEVICE_HEADER]: id,
      [APP_DEVICE_HEADER]: sent,
    });
    const { device } = store.openTapLink.mock.calls[0]![0] as { device: string };
    expect(device).toBe(appDeviceOf(new Headers({ [APP_DEVICE_HEADER]: sent })));
    expect(device).not.toBe(sent);
    expect(device).not.toBe(createHash("sha256").update(id).digest("hex"));
    // It says which phone, and changes nothing about the answer.
    expect(await res.json()).toMatchObject({ verified: true, tapLink: "fresh" });
  });

  it("a phone value that is not one is ignored: the cookie's phone is used, as for an older app", async () => {
    const id = newTapDeviceId();
    await callVerify(tapQuery(), { [TAP_DEVICE_HEADER]: id, [APP_DEVICE_HEADER]: "not-a-hash" });
    expect(store.openTapLink.mock.calls[0]![0]).toMatchObject({
      device: createHash("sha256").update(id).digest("hex"),
    });
  });

  it("the passport route does not listen to the app's header", async () => {
    await callDpp(tapQuery(), { [APP_DEVICE_HEADER]: "1".repeat(64) });
    expect(store.openTapLink.mock.calls[0]![0]).toMatchObject({ device: null });
  });

  it("asks with no device when the request carries none", async () => {
    await callVerify();
    expect(store.openTapLink.mock.calls[0]![0]).toMatchObject({ device: null });
  });

  it("a code that fails its check never reaches the store", async () => {
    const res = await callVerify("?picc=00112233445566778899AABBCCDDEEFF&cmac=0011223344556677");

    expect((await res.json()).verified).toBe(false);
    expect(store.openTapLink).not.toHaveBeenCalled();
  });

  it.each([
    ["fresh", { kind: "fresh" }],
    ["again", { kind: "again", secondsAgo: 5 }],
    ["used", { kind: "used" }],
    ["unavailable", { kind: "unavailable" }],
  ])("is never stored by a cache (%s)", async (_name, answer) => {
    store.openTapLink.mockResolvedValue(answer);
    const res = await callVerify();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("never says verified for anything but a fresh link or the same device again", async () => {
    for (const answer of [{ kind: "used" }, { kind: "unavailable" }, {}, null, { kind: "ok" }]) {
      store.openTapLink.mockResolvedValue(answer);
      const body = await (await callVerify()).json();
      expect(body.verified, JSON.stringify(answer)).toBe(false);
      expect(body, JSON.stringify(answer)).not.toHaveProperty("asset");
    }
  });
});

describe("GET /api/dpp — the machine-readable passport", () => {
  it("a fresh link: the passport, marked fresh, checked now", async () => {
    const before = Date.now();
    const res = await callDpp();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("x-tap-link")).toBe("fresh");
    expect(body.type).toContain("DigitalProductPassport");
    expect(Date.parse(body.validFrom)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(body.validFrom)).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("the same device again: the passport, marked again, dated to when the link was first opened", async () => {
    store.openTapLink.mockResolvedValue({ kind: "again", secondsAgo: 185 });
    const before = Date.now();

    const res = await callDpp();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("x-tap-link")).toBe("again");
    const checkedAt = Date.parse(body.validFrom);
    expect(checkedAt).toBeGreaterThanOrEqual(before - 185_000 - 1000);
    expect(checkedAt).toBeLessThanOrEqual(Date.now() - 185_000 + 1000);
  });

  it("a used link: no passport", async () => {
    store.openTapLink.mockResolvedValue({ kind: "used" });

    const res = await callDpp();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("x-tap-link")).toBe("used");
    expect(body).toEqual({ verified: false, reason: USED, tapLink: "used" });
    expect(JSON.stringify(body)).not.toContain(OWNER);
    expect(record.loadProduct).not.toHaveBeenCalled();
  });

  it("a store that does not answer: 503 and no passport", async () => {
    store.openTapLink.mockResolvedValue({ kind: "unavailable" });

    const res = await callDpp();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.verified).toBe(false);
    expect(body).not.toHaveProperty("type");
    expect(JSON.stringify(body)).not.toContain(OWNER);
  });

  it("tells the store which device is asking, on both forms of the address", async () => {
    const id = newTapDeviceId();
    const device = createHash("sha256").update(id).digest("hex");

    await callDpp(tapQuery(9), { [TAP_DEVICE_HEADER]: id });
    await callDpp(tapQuery(10), { [TAP_DEVICE_HEADER]: id }, "01/09506000134352/21/SN-1");

    expect(store.openTapLink.mock.calls.map(([request]) => request)).toEqual([
      { tagHash: uidToTagHash(UID), tokenId: "58", counter: 9, device, raw: rawOf(tapQuery(9)) },
      { tagHash: uidToTagHash(UID), tokenId: "58", counter: 10, device, raw: rawOf(tapQuery(10)) },
    ]);
  });

  it("passes on the caller's country, on both forms of the address", async () => {
    await callDpp(tapQuery(11), { "x-vercel-ip-country": "DE" });
    await callDpp(tapQuery(12), { "x-vercel-ip-country": "XX" }, "01/09506000134352/21/SN-1");

    expect(store.openTapLink.mock.calls.map(([request]) => request)).toEqual([
      {
        tagHash: uidToTagHash(UID),
        tokenId: "58",
        counter: 11,
        device: null,
        raw: rawOf(tapQuery(11)),
        country: "DE",
      },
      {
        tagHash: uidToTagHash(UID),
        tokenId: "58",
        counter: 12,
        device: null,
        raw: rawOf(tapQuery(12)),
      },
    ]);
  });

  it.each([
    ["fresh", { kind: "fresh" }],
    ["used", { kind: "used" }],
    ["unavailable", { kind: "unavailable" }],
  ])("is never stored by a cache (%s)", async (_name, answer) => {
    store.openTapLink.mockResolvedValue(answer);
    const res = await callDpp();
    expect(res.headers.get("cache-control")).toBe("no-store, no-cache, must-revalidate");
  });
});

/**
 * SEC-RESET-002 F2 (RESET-22): neither tap route gives out the owner's wallet
 * address. Both carry the per-item hash of it that /api/asset returns as
 * `owner_commitment`, so a caller who holds a candidate address can still
 * check it, and nobody is handed an address they did not already have.
 */
describe("GET /api/verify — verified only for a released or owned item (RESET-19, finding F3)", () => {
  const STATUS = ["verified", "failed", "unknown", "stale"];

  it.each([
    ["MINTED", 1, "unknown"],
    ["BOUND", 2, "unknown"],
    ["FLAGGED", 5, "failed"],
    ["RECYCLED", 6, "failed"],
  ] as const)(
    "a real tap of an item that is %s: not verified, the state still given",
    async (_name, state, recordStatus) => {
      chain.getAsset.mockResolvedValue({ ...ASSET, state });

      const res = await callVerify();
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.verified).toBe(false);
      expect(body.recordStatus).toBe(recordStatus);
      // The tap itself was good: the tag's code passed and the link is fresh.
      expect(body.physicalVerification).toBe("verified");
      expect(body.tapLink).toBe("fresh");
      expect(body.bound).toBe(true);
      expect(body.asset).toMatchObject({ tokenId: "58", stateCode: state });
    },
  );

  it.each([
    ["ACTIVATED", 3],
    ["CLAIMED", 4],
  ] as const)("a real tap of an item that is %s: verified, both halves", async (_name, state) => {
    chain.getAsset.mockResolvedValue({ ...ASSET, state });

    const body = await (await callVerify()).json();

    expect(body.verified).toBe(true);
    expect(body.recordStatus).toBe("verified");
    expect(body.physicalVerification).toBe("verified");
    expect(body.asset).toMatchObject({ stateCode: state });
  });

  it("the same phone again: still both halves, for a released item", async () => {
    store.openTapLink.mockResolvedValue({ kind: "again", secondsAgo: 30 });

    const body = await (await callVerify()).json();

    expect(body).toMatchObject({
      verified: true,
      tapLink: "again",
      recordStatus: "verified",
      physicalVerification: "verified",
    });
  });

  it("a tag whose code is wrong: the physical half failed, nothing about a record", async () => {
    const res = await callVerify("?picc=00112233445566778899AABBCCDDEEFF&cmac=0011223344556677");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.verified).toBe(false);
    expect(body.physicalVerification).toBe("failed");
    expect(body.recordStatus).toBe("unknown");
    expect(body).not.toHaveProperty("asset");
  });

  it("a real tag that belongs to no item: nothing to verify", async () => {
    chain.getTokenByTag.mockResolvedValue(0n);

    const body = await (await callVerify()).json();

    expect(body).toMatchObject({
      verified: false,
      bound: false,
      recordStatus: "unknown",
      physicalVerification: "unknown",
    });
  });

  it("the registry cannot be read: 502, nothing known", async () => {
    chain.getAsset.mockRejectedValue(new Error("rpc down"));

    const res = await callVerify();
    const body = await res.json();

    expect(res.status).toBe(502);
    expect(body).toMatchObject({
      verified: false,
      recordStatus: "unknown",
      physicalVerification: "unknown",
    });
  });

  it("the one-time store does not answer: 503, nothing known", async () => {
    store.openTapLink.mockResolvedValue({ kind: "unavailable" });

    const res = await callVerify();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body).toMatchObject({
      verified: false,
      recordStatus: "unknown",
      physicalVerification: "unknown",
    });
  });

  it("verified is true exactly when both halves are verified, over every outcome and state", async () => {
    const links = [
      { kind: "fresh" },
      { kind: "again", secondsAgo: 9 },
      { kind: "used" },
      { kind: "unavailable" },
    ];
    let asked = 0;
    let passes = 0;
    for (const link of links) {
      for (let state = 0; state <= 7; state++) {
        store.openTapLink.mockResolvedValue(link);
        chain.getAsset.mockResolvedValue({ ...ASSET, state });

        const body = await (await callVerify()).json();
        asked += 1;

        expect(typeof body.verified).toBe("boolean");
        expect(STATUS).toContain(body.recordStatus);
        expect(STATUS).toContain(body.physicalVerification);
        const both = body.recordStatus === "verified" && body.physicalVerification === "verified";
        expect(body.verified).toBe(both);
        if (body.verified) {
          passes += 1;
          expect([3, 4]).toContain(body.asset.stateCode);
          expect(["fresh", "again"]).toContain(body.tapLink);
        }
      }
    }
    expect(asked).toBe(32);
    // fresh and again, for ACTIVATED and CLAIMED: four ways to pass, no more.
    expect(passes).toBe(4);
  });
});

describe("the owner on the tap routes: a hash, never an address", () => {
  /** The documented formula, worked out here without the code under test. */
  const hashOf = (tokenId: bigint, owner: string) =>
    keccak256(
      encodeAbiParameters(parseAbiParameters("uint256, address, uint256, address"), [
        BigInt(CHAIN_ID),
        CONTRACT_ADDRESS,
        tokenId,
        owner as `0x${string}`,
      ]),
    );
  const EXPECTED = hashOf(58n, OWNER);
  const everywhere = (body: unknown) => JSON.stringify(body).toLowerCase();

  it("the hash is the one /api/asset uses for the same item", () => {
    expect(addressCommitment(58n, OWNER)).toBe(EXPECTED);
    expect(EXPECTED).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("/api/verify carries that hash in place of the owner", async () => {
    const body = await (await callVerify()).json();
    expect(body.asset.ownerCommitment).toBe(EXPECTED);
    expect(Object.keys(body.asset)).not.toContain("owner");
    expect(everywhere(body)).not.toContain(OWNER.toLowerCase());
  });

  it("/api/verify keeps every other field of the item it had", async () => {
    record.loadProduct.mockResolvedValue({ ...PRODUCT, origin: "South Korea", msrp: "49.50" });
    const body = await (await callVerify()).json();
    expect(Object.keys(body.asset).sort()).toEqual(
      [
        "brand",
        "image",
        "lifecycleState",
        "msrp",
        "name",
        "origin",
        "ownerCommitment",
        "sku",
        "stateCode",
        "timestamp",
        "tokenId",
      ].sort(),
    );
  });

  it("the passport carries the same hash in place of the owner", async () => {
    const body = await (await callDpp()).json();
    expect(body.credentialSubject.ownerCommitment).toBe(EXPECTED);
    expect(Object.keys(body.credentialSubject)).not.toContain("owner");
    expect(everywhere(body)).not.toContain(OWNER.toLowerCase());
  });

  it("is the same on both routes and on both forms of the passport address", async () => {
    const onVerify = (await (await callVerify()).json()).asset.ownerCommitment;
    const byNumber = (await (await callDpp()).json()).credentialSubject.ownerCommitment;
    const byCode = (await (await callDpp(tapQuery(), {}, "01/09506000134352/21/SN-1")).json())
      .credentialSubject.ownerCommitment;
    expect([onVerify, byNumber, byCode]).toEqual([EXPECTED, EXPECTED, EXPECTED]);
  });

  it("is tied to the item: the same owner hashes differently on another item", async () => {
    chain.getTokenByTag.mockResolvedValue(59n);
    const body = await (await callVerify()).json();
    expect(body.asset.ownerCommitment).toBe(hashOf(59n, OWNER));
    expect(body.asset.ownerCommitment).not.toBe(EXPECTED);
  });

  it("an item nobody owns has no hash, on either route", async () => {
    chain.getAsset.mockResolvedValue({ ...ASSET, owner: `0x${"0".repeat(40)}`, state: 3 });
    expect((await (await callVerify()).json()).asset.ownerCommitment).toBeNull();
    expect((await (await callDpp()).json()).credentialSubject.ownerCommitment).toBeNull();
  });

  it("the same phone opening its link again gets the hash too, never the address", async () => {
    store.openTapLink.mockResolvedValue({ kind: "again", secondsAgo: 30 });
    for (const body of [await (await callVerify()).json(), await (await callDpp()).json()]) {
      expect(everywhere(body)).toContain(EXPECTED);
      expect(everywhere(body)).not.toContain(OWNER.toLowerCase());
    }
  });

  it("no answer of either route names the owner's address, whatever the link's state", async () => {
    for (const answer of [
      { kind: "fresh" },
      { kind: "again", secondsAgo: 5 },
      { kind: "used" },
      { kind: "unavailable" },
    ]) {
      store.openTapLink.mockResolvedValue(answer);
      for (const res of [await callVerify(), await callDpp()]) {
        expect(everywhere(await res.json()), answer.kind).not.toContain(OWNER.toLowerCase());
      }
    }
  });
});
