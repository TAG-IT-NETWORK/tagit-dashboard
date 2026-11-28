import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { localTimeOf, phoneOf, tapContextOf } = await import("../tap-context");

const headers = (values: Record<string, string>) => ({
  get: (name: string) => values[name.toLowerCase()] ?? null,
});

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const SAMSUNG =
  "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36";
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 15; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0";
const EDGE_ANDROID =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0";
const MAC_SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

describe("phoneOf: two words for the phone, never its signature", () => {
  it.each([
    [IPHONE_SAFARI, { os: "ios", browser: "safari" }],
    [IPHONE_CHROME, { os: "ios", browser: "chrome" }],
    [ANDROID_CHROME, { os: "android", browser: "chrome" }],
    [SAMSUNG, { os: "android", browser: "samsung" }],
    [ANDROID_FIREFOX, { os: "android", browser: "firefox" }],
    [EDGE_ANDROID, { os: "android", browser: "edge" }],
    [MAC_SAFARI, { os: "other", browser: "safari" }],
    ["TAGIT/17 CFNetwork/1568.300.101 Darwin/24.2.0", { os: "ios", browser: "app" }],
    ["okhttp/4.12.0", { os: "android", browser: "app" }],
    ["curl/8.7.1", { os: "other", browser: "other" }],
  ])("%s", (ua, expected) => {
    expect(phoneOf(ua)).toEqual(expected);
  });

  it("gives nothing for no signature or an endless one", () => {
    expect(phoneOf(null)).toBeUndefined();
    expect(phoneOf("")).toBeUndefined();
    expect(phoneOf("A".repeat(1001))).toBeUndefined();
  });
});

describe("localTimeOf: an hour and a weekday, never the time zone", () => {
  const noonUtcSaturday = new Date("2026-11-28T12:00:00.000Z");

  it.each([
    ["UTC", { localHour: 12, localDow: 6 }],
    ["America/New_York", { localHour: 7, localDow: 6 }],
    ["Europe/Berlin", { localHour: 13, localDow: 6 }],
    ["Asia/Tokyo", { localHour: 21, localDow: 6 }],
    ["Pacific/Auckland", { localHour: 1, localDow: 0 }],
    ["Pacific/Honolulu", { localHour: 2, localDow: 6 }],
  ])("%s", (zone, expected) => {
    expect(localTimeOf(zone, noonUtcSaturday)).toEqual(expected);
  });

  it("midnight is hour 0, not 24", () => {
    expect(localTimeOf("UTC", new Date("2026-11-28T00:30:00.000Z"))).toEqual({
      localHour: 0,
      localDow: 6,
    });
  });

  it.each([null, "", "Mars/Olympus", "../etc/passwd", "UTC; drop", "A".repeat(65), "<script>"])(
    "gives nothing for %s",
    (zone) => {
      expect(localTimeOf(zone, noonUtcSaturday)).toBeUndefined();
    },
  );
});

describe("tapContextOf", () => {
  const now = new Date("2026-11-28T12:00:00.000Z");

  it("reads the host's region, city and time zone, and the phone", () => {
    expect(
      tapContextOf(
        headers({
          "x-vercel-ip-country-region": "fl",
          "x-vercel-ip-city": "S%C3%A3o%20Paulo",
          "x-vercel-ip-timezone": "America/New_York",
          "user-agent": ANDROID_CHROME,
        }),
        now,
      ),
    ).toEqual({
      region: "FL",
      city: "São Paulo",
      os: "android",
      browser: "chrome",
      localHour: 7,
      localDow: 6,
    });
  });

  it("leaves out whatever is missing or odd, and is undefined when nothing is left", () => {
    expect(tapContextOf(headers({ "x-vercel-ip-city": "Berlin" }), now)).toEqual({
      city: "Berlin",
    });
    expect(
      tapContextOf(
        headers({
          "x-vercel-ip-country-region": "Florida",
          "x-vercel-ip-city": "%E0%A4%A",
          "x-vercel-ip-timezone": "nowhere",
        }),
        now,
      ),
    ).toBeUndefined();
    expect(tapContextOf(headers({}), now)).toBeUndefined();
    for (const city of ["203.0.113.9", "12 Main Street", "<b>x</b>", "A".repeat(61), "%00"]) {
      expect(tapContextOf(headers({ "x-vercel-ip-city": city }), now)).toBeUndefined();
    }
  });

  it("never reads the address, and never returns the signature or the time zone", () => {
    const asked: string[] = [];
    const context = tapContextOf(
      {
        get: (name: string) => {
          asked.push(name.toLowerCase());
          return (
            (
              {
                "user-agent": IPHONE_SAFARI,
                "x-vercel-ip-timezone": "Europe/Berlin",
                "x-forwarded-for": "203.0.113.9",
                "x-real-ip": "203.0.113.9",
              } as Record<string, string>
            )[name.toLowerCase()] ?? null
          );
        },
      },
      now,
    );
    expect(asked.sort()).toEqual([
      "user-agent",
      "x-vercel-ip-city",
      "x-vercel-ip-country-region",
      "x-vercel-ip-timezone",
    ]);
    const sent = JSON.stringify(context);
    for (const never of ["203.0.113", "Mozilla", "Europe/Berlin", "iPhone OS"])
      expect(sent).not.toContain(never);
  });
});
