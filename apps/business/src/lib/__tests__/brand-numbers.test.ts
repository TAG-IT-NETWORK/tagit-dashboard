import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { evaluateAccess, type AccessSession } from "@/lib/access";
import {
  browserWords,
  busiestHourWords,
  canExportSales,
  CITY_MIN_PHONES,
  countryWords,
  hourWords,
  parseCustomers,
  shareWords,
  parseSaleTime,
  parseSales,
  parseSalesFile,
  parseTapNumbers,
  priceWords,
  saleMethodWords,
  saleStateWords,
  saleTimeWords,
  SALES_FILE_HEADER,
  SALES_FILE_MAX_BYTES,
} from "@/lib/brand-numbers";
import {
  getBrandCustomers,
  getBrandSales,
  getBrandSalesFile,
  getBrandTaps,
} from "@/lib/brand-services";
import { toBrandSession } from "@/lib/brand-session";

vi.mock("@/auth", () => ({ auth: vi.fn() }));

const as = (role: string) => toBrandSession({ email: "jane@acme.com", role, businessId: "acme" })!;
const fetchMock = vi.fn();
const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const text = (status: number, body: string) => Promise.resolve(new Response(body, { status }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("SERVICES_API_KEY", "test-key");
  vi.stubEnv("SERVICES_URL", "https://services.test/");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** What the finer numbers read as when an answer carries none. */
const NO_DETAILS = {
  detailsKnown: false,
  topRegions: [],
  topCities: [],
  phones: { ios: 0, android: 0, other: 0 },
  browsers: [],
  distinctPhones7: 0,
  distinctPhones30: 0,
  returningPhones30: 0,
  itemsTappedAgain30: 0,
  byHour: new Array(24).fill(0),
  byWeekday: new Array(7).fill(0),
};
const TAPS = {
  taps7: 3,
  taps30: 5,
  usedLinks7: 1,
  usedLinks30: 2,
  topItems: [{ tokenId: "63", name: "Day Cream", taps: 3 }],
  topCountries: [{ country: "DE", taps: 2 }],
  capped: false,
};
const SALE = {
  id: "u12",
  tokenId: "63",
  name: "Day Cream",
  price: "33.33",
  method: "crypto",
  state: "sold",
  at: "2026-11-27T08:09:10.000Z",
};

describe("who may download the sales file", () => {
  it("a Manager, and nobody else", () => {
    expect(canExportSales("admin")).toBe(true);
    for (const role of ["operator", "viewer", null] as const)
      expect(canExportSales(role)).toBe(false);
  });

  it("the gate lets everyone on the team read /sales and only a Manager reach the file", () => {
    const who = (role: "viewer" | "operator" | "admin"): AccessSession => ({
      authenticated: true,
      role,
      brand: "acme",
    });
    for (const role of ["viewer", "operator", "admin"] as const) {
      expect(evaluateAccess("/sales", who(role), "GET"), role).toBe("allow");
    }
    expect(evaluateAccess("/sales/export", who("admin"), "GET")).toBe("allow");
    for (const role of ["viewer", "operator"] as const) {
      expect(evaluateAccess("/sales/export", who(role), "GET"), role).not.toBe("allow");
      expect(evaluateAccess("/sales/export", who(role)), role).not.toBe("allow");
    }
    const nobody: AccessSession = { authenticated: false, role: null, brand: null };
    const staff: AccessSession = { authenticated: true, role: "admin", brand: null };
    for (const path of ["/sales", "/sales/export"]) {
      expect(evaluateAccess(path, nobody), path).toBe("signin");
      expect(evaluateAccess(path, staff), path).not.toBe("allow");
    }
    expect(evaluateAccess("/salesx", who("admin"))).not.toBe("allow");
  });
});

describe("parseTapNumbers", () => {
  it("reads the numbers, items and countries", () => {
    expect(parseTapNumbers(200, { ok: true, taps: TAPS })).toEqual({
      taps7: 3,
      taps30: 5,
      usedLinks7: 1,
      usedLinks30: 2,
      topItems: [{ item: "63", name: "Day Cream", taps: 3 }],
      topCountries: [{ country: "DE", taps: 2 }],
      ...NO_DETAILS,
      capped: false,
    });
  });

  const DETAILS = {
    topRegions: [{ country: "US", region: "FL", taps: 4 }],
    topCities: [{ country: "US", city: "Jacksonville", taps: 3 }],
    phones: { ios: 3, android: 1, other: 1 },
    browsers: [
      { browser: "safari", taps: 3 },
      { browser: "chrome", taps: 1 },
    ],
    distinctPhones7: 2,
    distinctPhones30: 3,
    returningPhones30: 1,
    itemsTappedAgain30: 2,
    byHour: Array.from({ length: 24 }, (_, h) => (h === 14 ? 3 : 0)),
    byWeekday: [0, 0, 0, 0, 1, 0, 3],
  };

  it("reads phones, places, distinct phones and times", () => {
    expect(parseTapNumbers(200, { ok: true, taps: { ...TAPS, ...DETAILS } })).toMatchObject({
      ...DETAILS,
      detailsKnown: true,
    });
  });

  it("says the finer numbers are not known when the answer carries none or only some", () => {
    expect(parseTapNumbers(200, { ok: true, taps: TAPS })!.detailsKnown).toBe(false);
    const needed = Object.keys(DETAILS).filter(
      (k) => !["topRegions", "topCities", "browsers"].includes(k),
    );
    for (const missing of needed) {
      const partial: Record<string, unknown> = { ...TAPS, ...DETAILS };
      delete partial[missing];
      expect(parseTapNumbers(200, { ok: true, taps: partial })!.detailsKnown, missing).toBe(false);
    }
    // Lists of the wrong length are not the lists: still not known.
    for (const wrong of [
      { byHour: [1, 2, 3] },
      { byWeekday: new Array(8).fill(0) },
      { phones: null },
    ]) {
      const odd = { ...TAPS, ...DETAILS, ...wrong };
      expect(parseTapNumbers(200, { ok: true, taps: odd })!.detailsKnown).toBe(false);
    }
    // Real zeros are known: a brand whose taps carried no details yet.
    const zeros = {
      topRegions: [],
      topCities: [],
      browsers: [],
      phones: { ios: 0, android: 0, other: 0 },
      distinctPhones7: 0,
      distinctPhones30: 0,
      returningPhones30: 0,
      itemsTappedAgain30: 0,
      byHour: new Array(24).fill(0),
      byWeekday: new Array(7).fill(0),
    };
    expect(parseTapNumbers(200, { ok: true, taps: { ...TAPS, ...zeros } })!.detailsKnown).toBe(
      true,
    );
  });

  it("an older answer without them reads as zeros and empty lists", () => {
    expect(parseTapNumbers(200, { ok: true, taps: TAPS })).toMatchObject(NO_DETAILS);
  });

  it("never names a city with fewer taps than the phones it needs, even when an answer carries one", () => {
    const parsed = parseTapNumbers(200, {
      ok: true,
      taps: {
        ...TAPS,
        topCities: [
          { country: "US", city: "Tinytown", taps: 2 },
          { country: "US", city: "Bigcity", taps: 3 },
        ],
      },
    })!;
    expect(parsed.topCities).toEqual([{ country: "US", city: "Bigcity", taps: 3 }]);
    expect(CITY_MIN_PHONES).toBe(3);
  });

  it("drops what it cannot trust in the details", () => {
    const parsed = parseTapNumbers(200, {
      ok: true,
      taps: {
        ...TAPS,
        topRegions: [
          { country: "us", region: "FL", taps: 1 },
          { country: "US", region: "Florida", taps: 1 },
          { country: "US", region: "<x", taps: 1 },
          null,
        ],
        topCities: [
          { country: "US", city: "203.0.113.9", taps: 9 },
          { country: "US", city: "<b>x</b>", taps: 9 },
          { country: "US", city: "12 Main St", taps: 9 },
        ],
        phones: { ios: -1, android: "4", other: 2, visitor: "abc" },
        browsers: [
          { browser: "Mozilla/5.0", taps: 5 },
          { browser: "constructor", taps: 5 },
          { browser: "safari", taps: 2 },
          { browser: "safari", taps: 9 },
        ],
        distinctPhones30: "many",
        byHour: [1, 2, 3],
        byWeekday: [0, 0, 0, 0, 0, 0, -1],
        visitors: ["000000000000000000000001"],
      },
    })!;
    expect(parsed.topRegions).toEqual([]);
    expect(parsed.topCities).toEqual([]);
    expect(parsed.phones).toEqual({ ios: 0, android: 0, other: 2 });
    expect(parsed.browsers).toEqual([{ browser: "safari", taps: 2 }]);
    expect(parsed.distinctPhones30).toBe(0);
    expect(parsed.byHour).toEqual(new Array(24).fill(0));
    expect(parsed.byWeekday).toEqual(new Array(7).fill(0));
    expect(JSON.stringify(parsed)).not.toMatch(/visitor|000000000000000000000001|Mozilla/);
  });

  it("puts shares, hours and browsers into words", () => {
    expect(shareWords(3, 5)).toBe("60%");
    expect(shareWords(1, 3)).toBe("33%");
    expect(shareWords(0, 0)).toBe("0%");
    expect(shareWords(9, 5)).toBe("100%");
    expect([0, 1, 11, 12, 13, 23].map(hourWords)).toEqual([
      "12 AM",
      "1 AM",
      "11 AM",
      "12 PM",
      "1 PM",
      "11 PM",
    ]);
    expect(hourWords(24)).toBe("");
    expect(busiestHourWords(DETAILS.byHour)).toBe("2 PM to 3 PM");
    expect(busiestHourWords(Array.from({ length: 24 }, (_, h) => (h === 23 ? 1 : 0)))).toBe(
      "11 PM to 12 AM",
    );
    expect(busiestHourWords(new Array(24).fill(0))).toBeNull();
    expect(busiestHourWords([1, 2])).toBeNull();
    expect(browserWords("app")).toBe("TAG IT app");
    expect(browserWords("samsung")).toBe("Samsung Internet");
  });

  it.each([
    ["a refusal", 403, { ok: true, taps: TAPS }],
    ["not ok", 200, { ok: false, taps: TAPS }],
    ["no numbers", 200, { ok: true }],
    ["a negative count", 200, { ok: true, taps: { ...TAPS, taps7: -1 } }],
    ["a fraction", 200, { ok: true, taps: { ...TAPS, taps30: 1.5 } }],
    ["text for a count", 200, { ok: true, taps: { ...TAPS, usedLinks7: "1" } }],
    ["nothing", 200, null],
  ])("gives null for %s", (_name, status, body) => {
    expect(parseTapNumbers(status, body)).toBeNull();
  });

  it("drops rows it cannot trust and keeps at most five", () => {
    const parsed = parseTapNumbers(200, {
      ok: true,
      taps: {
        ...TAPS,
        capped: "yes",
        topItems: [
          { tokenId: "0", name: "x", taps: 1 },
          { tokenId: "1 OR 1=1", name: "x", taps: 1 },
          { tokenId: 7, name: "x", taps: 1 },
          { tokenId: "8", name: "x", taps: 0 },
          null,
          { tokenId: "9", name: "  Cream‮\u0000  ", taps: 4 },
          { tokenId: "10", name: 5, taps: 1 },
        ],
        topCountries: [
          { country: "de", taps: 1 },
          { country: "DEU", taps: 1 },
          { country: "<b>", taps: 1 },
          { country: "FR", taps: "3" },
        ],
      },
    })!;
    expect(parsed.topItems).toEqual([
      { item: "9", name: "Cream", taps: 4 },
      { item: "10", name: null, taps: 1 },
    ]);
    expect(parsed.topCountries).toEqual([]);
    expect(parsed.capped).toBe(false);

    const many = Array.from({ length: 9 }, (_, i) => ({ tokenId: `${i + 1}`, name: "A", taps: 1 }));
    expect(
      parseTapNumbers(200, { ok: true, taps: { ...TAPS, topItems: many } })!.topItems,
    ).toHaveLength(5);
  });

  it("names a country in words", () => {
    expect(countryWords("DE")).toBe("Germany");
    expect(countryWords("US")).toBe("United States");
    expect(countryWords("de")).toBe("Unknown");
    expect(countryWords("<script>")).toBe("Unknown");
  });
});

describe("parseSales", () => {
  it("reads a page and where the next one starts", () => {
    expect(parseSales(200, { ok: true, sales: [SALE], next: "2026-11-27T08:09:10.000Z" })).toEqual({
      sales: [
        {
          key: "u12",
          item: "63",
          name: "Day Cream",
          price: "33.33",
          method: "crypto",
          state: "sold",
          at: "2026-11-27T08:09:10.000Z",
        },
      ],
      next: "2026-11-27T08:09:10.000Z",
    });
  });

  it("shows nothing of a buyer even when an answer carries one", () => {
    const page = parseSales(200, {
      ok: true,
      sales: [{ ...SALE, buyerWallet: "0xCBD1", paymentTxHash: "0x9e9e", orderId: "ord_1" }],
      next: null,
    })!;
    expect(Object.keys(page.sales[0]!).sort()).toEqual([
      "at",
      "item",
      "key",
      "method",
      "name",
      "price",
      "state",
    ]);
    expect(JSON.stringify(page)).not.toMatch(/0xCBD1|0x9e9e|ord_1/);
  });

  it.each([
    ["a made-up state", { state: "constructor" }],
    ["a made-up method", { method: "toString" }],
    ["a price that is not money", { price: "33.333" }],
    ["a price with a formula", { price: "=1+1" }],
    ["an item that is not a number", { tokenId: "63; drop" }],
    ["a time with no zone", { at: "2026-11-27T08:09:10" }],
    ["a time that is no date", { at: "2026-13-45T99:99:99Z" }],
  ])("drops a row with %s", (_name, over) => {
    expect(parseSales(200, { ok: true, sales: [{ ...SALE, ...over }, SALE] })!.sales).toHaveLength(
      1,
    );
  });

  it("an odd id is replaced, an odd name removed, an odd next ignored", () => {
    const page = parseSales(200, {
      ok: true,
      sales: [{ ...SALE, id: "../../x", name: "\u0000" }],
      next: "javascript:alert(1)",
    })!;
    expect(page.sales[0]).toMatchObject({ key: "2026-11-27T08:09:10.000Z-63", name: null });
    expect(page.next).toBeNull();
  });

  it.each([
    [403, { ok: true, sales: [] }],
    [200, { ok: false, sales: [] }],
    [200, { ok: true, sales: "none" }],
    [200, null],
  ])("gives null for an answer that is not a page (%s)", (status, body) => {
    expect(parseSales(status, body)).toBeNull();
  });

  it("puts states, methods, prices and times into words", () => {
    expect(saleStateWords("problem")).toBe("Needs attention");
    expect(saleStateWords("refund_due")).toBe("Refund due");
    expect(saleMethodWords("card")).toBe("Card");
    expect(priceWords("1234567.50")).toBe("$1,234,567.50");
    expect(priceWords("5.00")).toBe("$5.00");
    expect(priceWords("=1")).toBe("");
    expect(saleTimeWords("2026-11-27T08:09:10.000Z")).toBe("Nov 27, 2026, 8:09 AM UTC");
    expect(saleTimeWords("soon")).toBe("Date not known");
    expect(parseSaleTime("2026-11-27T08:09:10+02:00")).toBe("2026-11-27T08:09:10+02:00");
    expect(parseSaleTime(5)).toBeNull();
  });
});

describe("parseCustomers", () => {
  it("reads two counts and nothing else", () => {
    expect(
      parseCustomers(200, {
        ok: true,
        customers: { buyers: 12, repeatBuyers: 3, capped: false, wallets: ["0xabc"] },
      }),
    ).toEqual({ buyers: 12, repeatBuyers: 3 });
  });

  it.each([
    [403, { ok: true, customers: { buyers: 1, repeatBuyers: 0 } }],
    [200, { ok: false, customers: { buyers: 1, repeatBuyers: 0 } }],
    [200, { ok: true, customers: { buyers: "1", repeatBuyers: 0 } }],
    [200, { ok: true, customers: { buyers: 1, repeatBuyers: 2 } }],
    [200, { ok: true, customers: { buyers: -1, repeatBuyers: 0 } }],
    [200, { ok: true }],
    [200, null],
  ])("gives null for an answer that is not two counts (%#)", (status, body) => {
    expect(parseCustomers(status, body)).toBeNull();
  });

  it("is asked for the session's brand and is null on failure", async () => {
    fetchMock.mockReturnValueOnce(
      json(200, { ok: true, customers: { buyers: 2, repeatBuyers: 1 } }),
    );
    expect(await getBrandCustomers(as("viewer"))).toEqual({ buyers: 2, repeatBuyers: 1 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://services.test/api/v1/admin/insights/customers");
    expect(init.headers).toMatchObject({ "x-business-id": "acme" });
    fetchMock.mockRejectedValueOnce(new Error("down"));
    expect(await getBrandCustomers(as("viewer"))).toBeNull();
  });
});

describe("the calls", () => {
  const sent = () => fetchMock.mock.calls as Array<[string, RequestInit]>;

  it("ask for the session's brand, with GET and no body", async () => {
    fetchMock.mockReturnValueOnce(json(200, { ok: true, taps: TAPS }));
    fetchMock.mockReturnValueOnce(json(200, { ok: true, sales: [SALE], next: null }));
    expect((await getBrandTaps(as("viewer")))?.taps30).toBe(5);
    expect((await getBrandSales(as("viewer")))?.sales).toHaveLength(1);
    expect(sent().map(([url]) => url)).toEqual([
      "https://services.test/api/v1/admin/insights/taps",
      "https://services.test/api/v1/admin/insights/sales?limit=50",
    ]);
    for (const [, init] of sent()) {
      expect(init.method).toBe("GET");
      expect(init.body).toBeUndefined();
      expect(init.headers).toMatchObject({ "x-business-id": "acme", "x-actor": "jane@acme.com" });
    }
  });

  it("an older page is asked for by a checked time only", async () => {
    fetchMock.mockImplementation(() => json(200, { ok: true, sales: [], next: null }));
    await getBrandSales(as("viewer"), "2026-11-27T08:09:10.000Z");
    expect(sent()[0]![0]).toBe(
      "https://services.test/api/v1/admin/insights/sales?limit=50&before=2026-11-27T08%3A09%3A10.000Z",
    );
    for (const bad of ["yesterday", "2026-11-27&businessId=other", ["a"], 5, ""]) {
      expect(await getBrandSales(as("viewer"), bad)).toBeNull();
    }
    expect(sent()).toHaveLength(1);
  });

  it("a failed read is null, never a throw", async () => {
    fetchMock.mockRejectedValue(new Error("down"));
    expect(await getBrandTaps(as("admin"))).toBeNull();
    expect(await getBrandSales(as("admin"))).toBeNull();
    expect(await getBrandSalesFile(as("admin"))).toBeNull();
  });

  it("the file is asked for only by a Manager", async () => {
    fetchMock.mockImplementation(() => text(200, `${SALES_FILE_HEADER}\n"a"`));
    expect(await getBrandSalesFile(as("viewer"))).toBeNull();
    expect(await getBrandSalesFile(as("operator"))).toBeNull();
    expect(sent()).toHaveLength(0);
    expect(await getBrandSalesFile(as("admin"))).toBe(`${SALES_FILE_HEADER}\n"a"`);
    expect(sent()[0]![0]).toBe("https://services.test/api/v1/admin/insights/sales/export.csv");
  });

  it("only the file the API writes is handed on", () => {
    expect(parseSalesFile(200, SALES_FILE_HEADER)).toBe(SALES_FILE_HEADER);
    expect(parseSalesFile(200, `${SALES_FILE_HEADER}\n"x"`)).not.toBeNull();
    for (const [status, body] of [
      [403, `${SALES_FILE_HEADER}\n`],
      [200, '{"ok":false,"error":"BRAND_SALES_EXPORT_MANAGERS_ONLY"}'],
      [200, "<html>Sign in</html>"],
      [200, `${SALES_FILE_HEADER}<script>`],
      [200, null],
      [200, `${SALES_FILE_HEADER}\n${"x".repeat(SALES_FILE_MAX_BYTES)}`],
    ] as Array<[number, unknown]>) {
      expect(parseSalesFile(status, body)).toBeNull();
    }
  });
});
