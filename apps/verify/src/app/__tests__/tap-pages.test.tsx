import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The request's headers, as the middleware leaves them for a tap route.
const incoming = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => incoming.headers }));

// The check itself is replaced: these tests are about what the page hands it.
const taps = vi.hoisted(() => ({ startTapRun: vi.fn() }));
vi.mock("@/lib/tap-run", () => taps);

import Gs1ResolverPage, { metadata as gs1Metadata } from "@/app/01/[...segments]/page";
import SunVerifyPage, { metadata as sunMetadata } from "@/app/sun/page";
import { metadata as tagMetadata } from "@/app/tag/[uid]/page";
import { COPY } from "@/lib/consumer-copy";
import { startTapLookups } from "@/lib/tap-lookups";
import { TAP_DEVICE_HEADER, newTapDeviceId } from "@/lib/tap-device-cookie";

/**
 * TAP-T10: both tap pages hand the check the requesting device, so the same
 * phone can open its own link again. They hand it a hash of the id the
 * middleware set, never the id, and nothing at all when there is no id.
 */

const PICC = "00112233445566778899AABBCCDDEEFF";
const CMAC = "0011223344556677";
const RUN = {
  tagRead: true,
  secondTick: new Promise<boolean>(() => {}),
  resolution: new Promise<never>(() => {}),
};

const sun = (query: Record<string, string> = { picc: PICC, cmac: CMAC }) =>
  SunVerifyPage({ searchParams: Promise.resolve(query) });
const gs1 = (query: Record<string, string> = { picc: PICC, cmac: CMAC }) =>
  Gs1ResolverPage({
    params: Promise.resolve({ segments: ["09506000134352", "21", "SN-1"] }),
    searchParams: Promise.resolve(query),
  });

beforeEach(() => {
  incoming.headers = new Headers();
  taps.startTapRun.mockReset().mockReturnValue(RUN);
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe.each([
  ["/sun", sun],
  ["/01/…", gs1],
])("the %s page", (_name, page) => {
  it("hands the check a hash of the device id the middleware set", async () => {
    const id = newTapDeviceId();
    incoming.headers = new Headers({ [TAP_DEVICE_HEADER]: id });

    await page();

    expect(taps.startTapRun).toHaveBeenCalledExactlyOnceWith(PICC, CMAC, startTapLookups, {
      device: createHash("sha256").update(id).digest("hex"),
    });
    expect(JSON.stringify(taps.startTapRun.mock.calls)).not.toContain(id);
  });

  it("hands the check the reduced details of the request, and never the address or the browser's signature", async () => {
    const signature =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
    incoming.headers = new Headers({
      "x-vercel-ip-country": "de",
      "x-vercel-ip-country-region": "be",
      "x-vercel-ip-city": "Berlin",
      "x-vercel-ip-timezone": "Europe/Berlin",
      "x-vercel-ip-latitude": "52.5200",
      "x-vercel-ip-longitude": "13.4050",
      "x-forwarded-for": "203.0.113.9",
      "x-real-ip": "203.0.113.9",
      "user-agent": signature,
    });

    await page();

    expect(taps.startTapRun).toHaveBeenCalledExactlyOnceWith(PICC, CMAC, startTapLookups, {
      device: null,
      country: "DE",
      context: {
        region: "BE",
        city: "Berlin",
        os: "ios",
        browser: "safari",
        localHour: expect.any(Number),
        localDow: expect.any(Number),
      },
    });
    const sent = JSON.stringify(taps.startTapRun.mock.calls);
    for (const never of [
      "203.0.113.9",
      "52.52",
      "13.40",
      "Europe/Berlin",
      "Mozilla",
      "iPhone OS",
      "AppleWebKit",
    ]) {
      expect(sent).not.toContain(never);
    }
  });

  it("sends no details at all when the request carries none", async () => {
    incoming.headers = new Headers({ "x-vercel-ip-country": "US" });
    await page();
    expect(taps.startTapRun).toHaveBeenCalledExactlyOnceWith(PICC, CMAC, startTapLookups, {
      device: null,
      country: "US",
    });
  });

  it("hands it no device when the request carries no usable id", async () => {
    for (const headers of [new Headers(), new Headers({ [TAP_DEVICE_HEADER]: "not-an-id" })]) {
      taps.startTapRun.mockClear();
      incoming.headers = headers;

      await page();

      expect(taps.startTapRun).toHaveBeenCalledExactlyOnceWith(PICC, CMAC, startTapLookups, {
        device: null,
      });
    }
  });

  it("starts no check at all for a link with parts missing", async () => {
    await page({ picc: PICC });
    await page({});

    expect(taps.startTapRun).not.toHaveBeenCalled();
  });
});

/**
 * RESET-14: a shared tap link, and the browser tab, speak the shopper's words
 * on every route a tap can open. The two routes written into tags (/sun and
 * /01/…) are siblings of /tag/…, so each sets it for itself: left out, a page
 * inherits the site's default description, which names the network.
 */
describe("what a tap route calls itself", () => {
  it.each([
    ["/sun", sunMetadata],
    ["/01/…", gs1Metadata],
    ["/tag/…", tagMetadata],
  ])("%s uses the shopper's title and description", (_route, metadata) => {
    expect(metadata.title).toBe(COPY.linkPreview.title);
    expect(metadata.description).toBe(COPY.linkPreview.description);
  });

  it("says nothing about a network, a chain or a tag's technology", () => {
    const words = `${COPY.linkPreview.title} ${COPY.linkPreview.description}`;
    expect(words).not.toMatch(/\b(on-?chain|blockchain|Base|Sepolia|NFC|token|NFT|lifecycle)\b/i);
  });
});
