import { describe, expect, it } from "vitest";

import type { BrandSale } from "@/lib/brand-numbers";
import {
  centsWords,
  priceCents,
  salesByWeek,
  salesInWindow,
  salesSince,
  todayWords,
  weekdaysMondayFirst,
} from "@/lib/dashboard";
import { searchTerm } from "@/lib/search";

const NOW = new Date("2026-12-09T12:00:00Z");

function sale(at: string, price: string, state: BrandSale["state"] = "sold"): BrandSale {
  return { key: `${at}-${price}`, item: "1", name: "Visora One", price, method: "card", state, at };
}

describe("the home dashboard's arithmetic", () => {
  it("reads prices as whole cents and refuses anything malformed", () => {
    expect(priceCents("499.00")).toBe(49900);
    expect(priceCents("0.05")).toBe(5);
    for (const bad of ["499", "499.0", "-1.00", "1e3.00", "abc", ""]) {
      expect(priceCents(bad), bad).toBe(0);
    }
    expect(centsWords(275400)).toBe("$2,754.00");
    expect(centsWords(5)).toBe("$0.05");
  });

  it("counts only sold or processing sales inside the window", () => {
    const sales = [
      sale("2026-12-08T10:00:00Z", "499.00"),
      sale("2026-12-01T10:00:00Z", "379.00", "processing"),
      sale("2026-12-02T10:00:00Z", "379.00", "refunded"),
      sale("2026-12-03T10:00:00Z", "379.00", "problem"),
      sale("2026-11-01T10:00:00Z", "499.00"), // older than 30 days
      sale("2026-12-10T10:00:00Z", "499.00"), // after now
      sale("not a date", "499.00"),
    ];
    expect(salesInWindow(sales, 30, NOW)).toEqual({ count: 2, cents: 87800 });
  });

  it("puts each sale in the week it happened, oldest week first", () => {
    const weeks = salesByWeek(
      [
        sale("2026-12-09T11:00:00Z", "499.00"), // this week
        sale("2026-12-03T11:00:00Z", "379.00"), // this week (Dec 2 12:00 onwards)
        sale("2026-11-30T11:00:00Z", "499.00"), // the week before
        sale("2026-11-12T13:00:00Z", "499.00"), // the first of the four weeks
        sale("2026-11-10T11:00:00Z", "499.00"), // before the four weeks: left out
        sale("2026-12-09T11:30:00Z", "100.00", "refunded"),
      ],
      NOW,
      4,
    );
    expect(weeks.map((w) => w.value)).toEqual([1, 0, 1, 2]);
    expect(weeks.map((w) => w.label)).toEqual(["Nov 11", "Nov 18", "Nov 25", "Dec 2"]);
    expect(weeks[3]!.cents).toBe(87800);
  });

  it("starts the week on Monday although the API sends Sunday first", () => {
    const days = weekdaysMondayFirst(
      [7, 1, 2, 3, 4, 5, 6],
      ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    );
    expect(days.map((d) => d.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(days.map((d) => d.value)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("writes today's date in words, in UTC", () => {
    expect(todayWords(NOW)).toBe("Wednesday 9 December");
  });
});

describe("the top-bar product search", () => {
  it("keeps only the words a product name can hold, at most 80", () => {
    expect(searchTerm("Visora One")).toBe("Visora One");
    expect(searchTerm(["Sport", "ignored"])).toBe("Sport");
    expect(searchTerm('<script>alert("x")</script>')).toBe("scriptalertxscript");
    expect(searchTerm("  café & co.  ")).toBe("café & co.");
    expect(searchTerm("x".repeat(200))).toHaveLength(80);
    expect(searchTerm(undefined)).toBe("");
    expect(searchTerm(42)).toBe("");
  });
});

describe("loading every sale of the window", () => {
  const page = (ats: string[], next: string | null) => ({
    sales: ats.map((at) => sale(at, "100.00")),
    next,
  });
  const since = new Date("2026-11-09T12:00:00Z");

  it("follows pages until a sale older than the window, then stops", async () => {
    const pages: Record<string, ReturnType<typeof page>> = {
      first: page(["2026-12-09T10:00:00Z", "2026-12-01T10:00:00Z"], "c1"),
      c1: page(["2026-11-20T10:00:00Z", "2026-11-01T10:00:00Z"], "c2"),
      c2: page(["2026-10-01T10:00:00Z"], null),
    };
    const asked: Array<string | undefined> = [];
    const out = await salesSince(async (before) => {
      asked.push(before);
      return pages[before ?? "first"]!;
    }, since);
    expect(asked).toEqual([undefined, "c1"]);
    expect(out).toMatchObject({ complete: true });
    expect(out!.sales).toHaveLength(4);
    // The 30-day totals then count only the sales inside the window.
    expect(salesInWindow(out!.sales, 30, NOW).count).toBe(3);
  });

  it("says when it stopped early, and null when nothing could be read", async () => {
    const endless = await salesSince(async () => page(["2026-12-08T10:00:00Z"], "more"), since, 3);
    expect(endless).toMatchObject({ complete: false });
    expect(endless!.sales).toHaveLength(3);
    let calls = 0;
    const broken = await salesSince(
      async () => (calls++ === 0 ? page(["2026-12-08T10:00:00Z"], "x") : null),
      since,
    );
    expect(broken).toMatchObject({ complete: false });
    expect(await salesSince(async () => null, since)).toBeNull();
  });
});
