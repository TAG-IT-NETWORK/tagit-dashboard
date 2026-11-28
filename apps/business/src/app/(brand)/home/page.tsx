import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { SIGN_IN_PATH } from "@/lib/access";
import { activeProductCount, countWords, tileNumber } from "@/lib/brand-catalog";
import {
  browserWords,
  busiestHourWords,
  CITY_MIN_PHONES,
  countryWords,
  hourWords,
  shareWords,
  WEEKDAY_WORDS,
} from "@/lib/brand-numbers";
import type { TapNumbers } from "@/lib/brand-numbers";
import { loadBrand, loadItemCounts, loadProducts, loadTaps } from "@/lib/brand-request";
import { roleWords } from "@/lib/brand-view";

export const metadata: Metadata = { title: "Home · TAG IT Business" };

/** One row of a small bar list: a label, a bar as wide as its share, and the number. */
function BarRow({ label, value, most }: { label: string; value: number; most: number }) {
  const width = most > 0 && value > 0 ? Math.max(2, Math.round((value / most) * 100)) : 0;
  return (
    <li className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3">
      <span className="truncate">{label}</span>
      <span aria-hidden className="h-2 rounded-full bg-muted">
        <span className="block h-2 rounded-full bg-foreground/70" style={{ width: `${width}%` }} />
      </span>
      <span className="tabular-nums text-muted-foreground">{value.toLocaleString("en-US")}</span>
    </li>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border p-5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">{value}</dd>
      <dd className="mt-1 text-xs text-muted-foreground">{hint}</dd>
    </div>
  );
}

/** The brand home (TAP-T17, slice 2: the brand's own numbers). */
export default async function BrandHomePage() {
  // All the reads start together: a slow services answer is waited for once.
  const [brand, products, counts, taps] = await Promise.all([
    loadBrand(),
    loadProducts(),
    loadItemCounts(),
    loadTaps(),
  ]);
  if (brand === null) redirect(SIGN_IN_PATH);
  const { session, profile } = brand;

  const productCount = products ? activeProductCount(products) : null;
  const missing = productCount === null || counts === null;
  const nothingYet = productCount === 0 && counts !== null && counts.items === 0;

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Welcome, {profile.name}</h1>
        <p className="text-sm text-muted-foreground">
          Signed in as {session.email} · {roleWords(session.role)}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Products" value={tileNumber(productCount)} hint="In your catalog" />
        <Tile label="Items" value={tileNumber(counts?.items ?? null)} hint="Made so far" />
        <Tile
          label="For sale"
          value={tileNumber(counts?.forSale ?? null)}
          hint="Listed with a price"
        />
        <Tile
          label="With customers"
          value={tileNumber(counts?.withCustomers ?? null)}
          hint="Claimed by their owner"
        />
      </dl>

      {missing ? (
        <p role="status" className="text-sm text-muted-foreground">
          Some numbers could not be loaded just now. Refresh the page in a moment.
        </p>
      ) : null}

      {counts !== null && counts.flagged > 0 ? (
        <p
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
        >
          {countWords(counts.flagged, "item is", "items are")} flagged as lost, stolen or under
          review. Your TAG IT contact can tell you more.
        </p>
      ) : null}

      <section className="space-y-4" aria-labelledby="taps-heading">
        <div className="space-y-1">
          <h2 id="taps-heading" className="text-lg font-semibold">
            Taps
          </h2>
          <p className="text-sm text-muted-foreground">
            How often shoppers tapped your items with a phone.
          </p>
        </div>
        {taps === null ? (
          <p role="status" className="rounded-xl border p-4 text-sm text-muted-foreground">
            The tap numbers could not be loaded just now. Refresh the page in a moment.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Tile label="Taps, 7 days" value={tileNumber(taps.taps7)} hint="New taps this week" />
              <Tile
                label="Taps, 30 days"
                value={tileNumber(taps.taps30)}
                hint="New taps this month"
              />
              <Tile
                label="Links reused, 7 days"
                value={tileNumber(taps.usedLinks7)}
                hint="A tap link opened again"
              />
              <Tile
                label="Links reused, 30 days"
                value={tileNumber(taps.usedLinks30)}
                hint="Copied, forwarded or old"
              />
            </dl>
            {taps.capped ? (
              <p role="status" className="text-xs text-muted-foreground">
                There were more taps than this page counts. The numbers shown are the most recent.
              </p>
            ) : null}
            {taps.taps30 === 0 ? (
              <p className="rounded-xl border p-4 text-sm text-muted-foreground">
                No taps in the last 30 days. Taps are counted from 28 November 2026.
              </p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border p-5">
                  <h3 className="text-sm font-medium">Most tapped items, 30 days</h3>
                  <ol className="mt-3 space-y-2 text-sm">
                    {taps.topItems.map((row) => (
                      <li key={row.item} className="flex items-baseline justify-between gap-4">
                        <span className="min-w-0 break-words">
                          {row.name ?? "Item"}{" "}
                          <span className="text-muted-foreground">· item {row.item}</span>
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {countWords(row.taps, "tap", "taps")}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="rounded-xl border p-5">
                  <h3 className="text-sm font-medium">Where taps came from, 30 days</h3>
                  {taps.topCountries.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">Not known yet.</p>
                  ) : (
                    <ol className="mt-3 space-y-2 text-sm">
                      {taps.topCountries.map((row) => (
                        <li key={row.country} className="flex items-baseline justify-between gap-4">
                          <span>{countryWords(row.country)}</span>
                          <span className="shrink-0 tabular-nums">
                            {countWords(row.taps, "tap", "taps")}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            )}
            {/* Only when the answer really carried them: missing is not zero. */}
            {taps.taps30 > 0 && taps.detailsKnown ? <TapDetails taps={taps} /> : null}
          </>
        )}
      </section>

      <section className="rounded-xl border p-6">
        <h2 className="text-lg font-semibold">Your products</h2>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          {nothingYet
            ? "Nothing is set up yet. Add your first product on the Products page."
            : "See every product in your catalog, its price and how many items were made."}
        </p>
        <Link
          href="/products"
          className="mt-4 inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
        >
          View products
        </Link>
      </section>
    </div>
  );
}

/**
 * The finer tap numbers (TAP-T18 follow-up): phones, places and times. All of
 * it is counts. Nothing here can single out a shopper: a city is named only
 * when several different phones tapped from it, and a phone is only ever
 * counted.
 */
function TapDetails({ taps }: { taps: TapNumbers }) {
  const phoneTotal = taps.phones.ios + taps.phones.android + taps.phones.other;
  const busiest = busiestHourWords(taps.byHour);
  const hourMost = Math.max(...taps.byHour);
  const dayMost = Math.max(...taps.byWeekday);
  // Sixteen waking hours read better than twenty-four thin bars; the quiet
  // night hours are added only when someone tapped then.
  const nightTaps = taps.byHour.slice(0, 6).reduce((a, b) => a + b, 0);
  const hours = taps.byHour.map((n, h) => ({ h, n })).filter(({ h }) => nightTaps > 0 || h >= 6);

  return (
    <>
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile
          label="Different phones, 7 days"
          value={tileNumber(taps.distinctPhones7)}
          hint="Counted, never identified"
        />
        <Tile
          label="Different phones, 30 days"
          value={tileNumber(taps.distinctPhones30)}
          hint="About: counted month by month"
        />
        <Tile
          label="Phones that came back"
          value={tileNumber(taps.returningPhones30)}
          hint="Tapped on two or more days"
        />
        <Tile
          label="Items tapped again"
          value={tileNumber(taps.itemsTappedAgain30)}
          hint="More than once in 30 days"
        />
      </dl>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border p-5">
          <h3 className="text-sm font-medium">Phones, 30 days</h3>
          {phoneTotal === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Not known yet.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {(
                [
                  ["iPhone", taps.phones.ios],
                  ["Android", taps.phones.android],
                  ["Other", taps.phones.other],
                ] as const
              )
                .filter(([, n]) => n > 0)
                .map(([label, n]) => (
                  <li key={label} className="flex items-baseline justify-between gap-4">
                    <span>{label}</span>
                    <span className="shrink-0 tabular-nums">{shareWords(n, phoneTotal)}</span>
                  </li>
                ))}
            </ul>
          )}
          {taps.browsers.length > 0 ? (
            <>
              <h4 className="mt-4 text-xs font-medium text-muted-foreground">Opened with</h4>
              <ul className="mt-2 space-y-1 text-sm">
                {taps.browsers.slice(0, 4).map((row) => (
                  <li key={row.browser} className="flex items-baseline justify-between gap-4">
                    <span>{browserWords(row.browser)}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {countWords(row.taps, "tap", "taps")}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>

        <div className="rounded-xl border p-5">
          <h3 className="text-sm font-medium">Regions and cities, 30 days</h3>
          {taps.topRegions.length === 0 && taps.topCities.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Not known yet.</p>
          ) : (
            <>
              <ol className="mt-3 space-y-2 text-sm">
                {taps.topRegions.map((row) => (
                  <li
                    key={`${row.country}-${row.region}`}
                    className="flex items-baseline justify-between gap-4"
                  >
                    <span className="min-w-0 break-words">
                      {countryWords(row.country)}{" "}
                      <span className="text-muted-foreground">· {row.region}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {countWords(row.taps, "tap", "taps")}
                    </span>
                  </li>
                ))}
              </ol>
              {taps.topCities.length > 0 ? (
                <ol className="mt-4 space-y-1 text-sm">
                  {taps.topCities.map((row) => (
                    <li
                      key={`${row.country}-${row.city}`}
                      className="flex items-baseline justify-between gap-4"
                    >
                      <span className="min-w-0 break-words">{row.city}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {countWords(row.taps, "tap", "taps")}
                      </span>
                    </li>
                  ))}
                </ol>
              ) : null}
              <p className="mt-3 text-xs text-muted-foreground">
                A city is listed once {CITY_MIN_PHONES} or more different phones tapped from it.
              </p>
            </>
          )}
        </div>
      </div>

      <div className="rounded-xl border p-5">
        <h3 className="text-sm font-medium">When people tap, 30 days</h3>
        {busiest === null ? (
          <p className="mt-3 text-sm text-muted-foreground">Not known yet.</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-muted-foreground">
              Busiest hour: {busiest}, in the shopper&apos;s own time.
            </p>
            <div className="mt-4 grid gap-6 md:grid-cols-2">
              <ul className="space-y-1 text-xs" aria-label="Taps by hour of the day">
                {hours.map(({ h, n }) => (
                  <BarRow key={h} label={hourWords(h)} value={n} most={hourMost} />
                ))}
              </ul>
              <ul className="space-y-1 text-xs" aria-label="Taps by day of the week">
                {WEEKDAY_WORDS.map((day, i) => (
                  <BarRow key={day} label={day} value={taps.byWeekday[i] ?? 0} most={dayMost} />
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </>
  );
}
