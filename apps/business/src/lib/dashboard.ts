import type { BrandSale, SalesPage } from "@/lib/brand-numbers";

/**
 * The home dashboard's arithmetic, kept apart from the page so it can be
 * tested. Every figure comes from the brand's own sales list as tagit-services
 * sends it; nothing is estimated or filled in.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Sales that count as money in: sold or still being processed. */
export function countsAsSold(sale: BrandSale): boolean {
  return sale.state === "sold" || sale.state === "processing";
}

/** Whole cents of a "1234.50" price; 0 for anything malformed. */
export function priceCents(price: string): number {
  if (!/^\d{1,9}\.\d{2}$/.test(price)) return 0;
  const [whole, cents] = price.split(".") as [string, string];
  return Number(whole) * 100 + Number(cents);
}

/** "$1,234.50" from cents. */
export function centsWords(cents: number): string {
  const dollars = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, "0");
  return `$${dollars.toLocaleString("en-US")}.${rest}`;
}

export interface SalesWindow {
  count: number;
  cents: number;
}

/** Sales in the last `days` days before `now`, that count as sold. */
export function salesInWindow(sales: BrandSale[], days: number, now: Date): SalesWindow {
  const from = now.getTime() - days * DAY_MS;
  let count = 0;
  let cents = 0;
  for (const sale of sales) {
    const at = Date.parse(sale.at);
    if (!Number.isFinite(at) || at < from || at > now.getTime() || !countsAsSold(sale)) continue;
    count += 1;
    cents += priceCents(sale.price);
  }
  return { count, cents };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Sales per week for the last `weeks` weeks, oldest first; the last bucket ends
 * at `now`. Each bucket is labelled with the date it starts (UTC).
 */
export function salesByWeek(
  sales: BrandSale[],
  now: Date,
  weeks = 4,
): Array<{ label: string; value: number; cents: number }> {
  const end = now.getTime();
  const buckets = Array.from({ length: weeks }, (_, i) => {
    const start = new Date(end - (weeks - i) * 7 * DAY_MS);
    return {
      label: `${MONTHS[start.getUTCMonth()]} ${start.getUTCDate()}`,
      from: start.getTime(),
      value: 0,
      cents: 0,
    };
  });
  for (const sale of sales) {
    const at = Date.parse(sale.at);
    if (!Number.isFinite(at) || at > end || !countsAsSold(sale)) continue;
    for (let i = buckets.length - 1; i >= 0; i--) {
      const bucket = buckets[i]!;
      if (at >= bucket.from) {
        bucket.value += 1;
        bucket.cents += priceCents(sale.price);
        break;
      }
    }
  }
  return buckets.map(({ label, value, cents }) => ({ label, value, cents }));
}

/** Taps by weekday, Monday first (the API sends Sunday first). */
export function weekdaysMondayFirst(
  byWeekday: number[],
  words: readonly string[],
): Array<{ label: string; value: number }> {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return order.map((i) => ({ label: words[i] ?? "", value: byWeekday[i] ?? 0 }));
}

/** "Wednesday, 9 December" in UTC, for the greeting line. */
export function todayWords(now: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(now);
}

/**
 * The brand's sales back to `since`, newest first, following the API's pages
 * (50 a page) up to `maxPages`. `complete` is false when it stopped before
 * reaching `since`, so totals can say they cover the most recent sales only.
 * Null when the first page could not be read.
 */
export async function salesSince(
  fetchPage: (before: string | undefined) => Promise<SalesPage | null>,
  since: Date,
  maxPages = 6,
): Promise<{ sales: BrandSale[]; complete: boolean } | null> {
  const sales: BrandSale[] = [];
  let before: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const result = await fetchPage(before);
    if (result === null) return page === 0 ? null : { sales, complete: false };
    sales.push(...result.sales);
    const oldest = result.sales.at(-1);
    const reached = oldest !== undefined && Date.parse(oldest.at) < since.getTime();
    if (result.next === null || reached) return { sales, complete: true };
    before = result.next;
  }
  return { sales, complete: false };
}
