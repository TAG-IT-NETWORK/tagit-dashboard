import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  Box,
  Plus,
  Receipt,
  ShoppingBag,
  Smartphone,
  Tag,
  Users,
} from "lucide-react";

import { AskSuggestions } from "@/components/assistant-panel";
import { ColumnChart, PageHeader, Panel, Pill, ProductPhoto, StatCard } from "@/components/ui-kit";
import { SIGN_IN_PATH } from "@/lib/access";
import { assistantEnabled } from "@/lib/assistant/config";
import { activeProductCount, countWords, tileNumber, type Product } from "@/lib/brand-catalog";
import {
  priceWords,
  saleMethodWords,
  saleStateWords,
  saleTimeWords,
  WEEKDAY_WORDS,
  type BrandSale,
} from "@/lib/brand-numbers";
import { canEditProducts } from "@/lib/brand-product-form";
import { loadBrand, loadItemCounts, loadProducts, loadTaps } from "@/lib/brand-request";
import { getBrandCustomers, getBrandProduct, getBrandSales } from "@/lib/brand-services";
import {
  centsWords,
  salesByWeek,
  salesInWindow,
  salesSince,
  todayWords,
  weekdaysMondayFirst,
} from "@/lib/dashboard";

const DAY_MS = 24 * 60 * 60 * 1000;

export const metadata: Metadata = { title: "Home · TAG IT Business" };

const SALE_TONE: Record<BrandSale["state"], "green" | "blue" | "amber" | "gray" | "red"> = {
  sold: "green",
  processing: "blue",
  refund_due: "amber",
  refunded: "gray",
  problem: "red",
};

/** The brand home: the brand's own numbers at a glance (TAP-T17, TAP-T18). */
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

  const live = (products?.products ?? []).filter((p) => p.status !== "archived");
  const now = new Date();
  const [sales, customers, details] = await Promise.all([
    // Every sale of the last 30 days, not just the first page of 50.
    salesSince((before) => getBrandSales(session, before), new Date(now.getTime() - 30 * DAY_MS)),
    getBrandCustomers(session),
    // Photos live on each product's own record; a brand has a handful.
    Promise.all(live.slice(0, 6).map((p) => getBrandProduct(session, p.id))),
  ]);
  const photoOf = new Map<string, string | null>();
  live.slice(0, 6).forEach((p, i) => photoOf.set(p.id, details[i]?.photoUrl ?? null));
  const photoByName = new Map<string, string | null>();
  live.forEach((p) => photoByName.set(p.name, photoOf.get(p.id) ?? null));

  const saleList = sales?.sales ?? [];
  const month = salesInWindow(saleList, 30, now);
  const weeks = salesByWeek(saleList, now, 4);
  const productCount = products ? activeProductCount(products) : null;
  const editor = canEditProducts(session.role);
  const first = live[0] ?? null;

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Welcome back, ${profile.name}`}
        description={todayWords(now)}
        actions={
          <>
            <Link
              href="/insights"
              className="inline-flex h-9 items-center gap-2 rounded-lg border bg-white px-3 text-sm font-medium hover:bg-muted"
            >
              <BarChart3 aria-hidden className="h-4 w-4" /> Insights
            </Link>
            {editor ? (
              <Link
                href="/products/new"
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Plus aria-hidden className="h-4 w-4" /> New product
              </Link>
            ) : null}
          </>
        }
      />

      {counts !== null && counts.flagged > 0 ? (
        <p
          role="status"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
        >
          {countWords(counts.flagged, "item is", "items are")} flagged as lost, stolen or under
          review. Your TAG IT contact can tell you more.
        </p>
      ) : null}

      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          icon={Box}
          label="Items made"
          value={tileNumber(counts?.items ?? null)}
          hint={
            productCount === null
              ? "Products not loaded"
              : `Across ${countWords(productCount, "product", "products")}`
          }
        />
        <StatCard
          icon={Tag}
          label="For sale"
          value={tileNumber(counts?.forSale ?? null)}
          hint="Listed with a price"
        />
        <StatCard
          icon={Users}
          label="With customers"
          value={tileNumber(counts?.withCustomers ?? null)}
          hint="Registered to their owner"
        />
        <StatCard
          icon={Smartphone}
          label="Taps, 30 days"
          value={tileNumber(taps?.taps30 ?? null)}
          hint={taps ? `${countWords(taps.taps7, "tap", "taps")} this week` : "Not loaded"}
        />
      </dl>

      {assistantEnabled() ? (
        <Panel
          title="Ask TAG IT"
          description="Ask about your products, items, sales and taps in plain words. Answers come from your own data."
        >
          <AskSuggestions />
        </Panel>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          className="lg:col-span-2"
          title="Sales, last 4 weeks"
          description={
            sales === null
              ? "Sales could not be loaded just now."
              : `${countWords(month.count, "sale", "sales")} · ${centsWords(month.cents)} in the last 30 days${sales.complete ? "" : ` (from the latest ${saleList.length})`}`
          }
          action={
            <Link href="/sales" className="text-xs font-medium text-brand hover:underline">
              All sales
            </Link>
          }
        >
          <ColumnChart
            label="Sales per week, last four weeks"
            data={weeks.map((w) => ({ label: `Wk of ${w.label}`, value: w.value }))}
            highlightLast
          />
        </Panel>
        <Panel title="Customers" description="People who bought one of your items.">
          {customers === null ? (
            <p className="text-sm text-muted-foreground">Not loaded just now.</p>
          ) : (
            <dl className="space-y-4">
              <div>
                <dt className="text-xs text-muted-foreground">Buyers</dt>
                <dd className="text-3xl font-semibold tabular-nums">{customers.buyers}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Bought again</dt>
                <dd className="text-3xl font-semibold tabular-nums">{customers.repeatBuyers}</dd>
              </div>
              <p className="text-xs text-muted-foreground">
                Counted, never identified. Each tap brings the owner back to your own site.
              </p>
            </dl>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          title="When people tap"
          description="Taps by day of the week, last 30 days."
          action={
            <Link href="/insights" className="text-xs font-medium text-brand hover:underline">
              Details
            </Link>
          }
        >
          {taps === null ? (
            <p className="text-sm text-muted-foreground">Not loaded just now.</p>
          ) : taps.taps30 === 0 ? (
            <p className="text-sm text-muted-foreground">No taps in the last 30 days yet.</p>
          ) : !taps.detailsKnown ? (
            <p className="text-sm text-muted-foreground">
              {countWords(taps.taps30, "tap", "taps")} in 30 days. The day-by-day view is not
              available yet.
            </p>
          ) : (
            <ColumnChart
              label="Taps by day of the week"
              data={weekdaysMondayFirst(taps.byWeekday, WEEKDAY_WORDS)}
              height={120}
            />
          )}
        </Panel>
        <Panel className="lg:col-span-2" title="Most tapped items" description="Last 30 days.">
          {taps === null || taps.topItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No taps yet.</p>
          ) : (
            <ol className="divide-y">
              {taps.topItems.slice(0, 5).map((row) => (
                <li key={row.item} className="flex items-center gap-3 py-2.5">
                  <ProductPhoto
                    src={row.name ? (photoByName.get(row.name) ?? null) : null}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-lg"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{row.name ?? "Item"}</span>
                    <span className="block text-xs text-muted-foreground">Item {row.item}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums">
                    {countWords(row.taps, "tap", "taps")}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          className="lg:col-span-2"
          title="Your products"
          action={
            <Link href="/products" className="text-xs font-medium text-brand hover:underline">
              All products
            </Link>
          }
        >
          {live.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing is set up yet. Add your first product to get started.
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {live.slice(0, 3).map((product) => (
                <ProductTile
                  key={product.id}
                  product={product}
                  photo={photoOf.get(product.id) ?? null}
                />
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          title="Recent sales"
          action={
            <Link href="/sales" className="text-xs font-medium text-brand hover:underline">
              View all
            </Link>
          }
        >
          {saleList.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sales yet.</p>
          ) : (
            <ul className="divide-y">
              {saleList.slice(0, 5).map((sale) => (
                <li key={sale.key} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">
                      {sale.name ?? `Item ${sale.item}`}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {saleMethodWords(sale.method)} · {saleTimeWords(sale.at)}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-medium tabular-nums">
                      {priceWords(sale.price)}
                    </span>
                    <Pill tone={SALE_TONE[sale.state]}>{saleStateWords(sale.state)}</Pill>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {first ? (
        <Panel title="Next steps">
          <ul className="grid gap-3 sm:grid-cols-3">
            <QuickLink
              href={`/products/${first.id}/make`}
              icon={Box}
              title="Make items"
              text="Add a run of tagged items for a product."
            />
            <QuickLink
              href={`/products/${first.id}/items`}
              icon={ShoppingBag}
              title="Put items on sale"
              text="Set a price and sell from the tap page."
            />
            <QuickLink
              href="/sales"
              icon={Receipt}
              title="Check sales"
              text="Every sale with its price and how it was paid."
            />
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

function ProductTile({ product, photo }: { product: Product; photo: string | null }) {
  return (
    <li>
      <Link
        href={`/products/${product.id}`}
        className="group block overflow-hidden rounded-xl border bg-white transition-shadow hover:shadow-md"
      >
        <ProductPhoto src={photo} alt={product.name} className="aspect-square w-full" />
        <span className="block p-3">
          <span className="block truncate text-sm font-medium group-hover:underline">
            {product.name}
          </span>
          <span className="mt-0.5 flex items-center justify-between text-xs text-muted-foreground">
            <span>{product.price ?? "No price"}</span>
            <span>{product.items === null ? "" : countWords(product.items, "item", "items")}</span>
          </span>
        </span>
      </Link>
    </li>
  );
}

function QuickLink({
  href,
  icon: Icon,
  title,
  text,
}: {
  href: string;
  icon: typeof Box;
  title: string;
  text: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="group flex h-full items-start gap-3 rounded-xl border p-4 transition-colors hover:border-brand/40 hover:bg-brand-soft/50"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
          <Icon aria-hidden className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-sm font-medium">
            {title}
            <ArrowRight
              aria-hidden
              className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100"
            />
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{text}</span>
        </span>
      </Link>
    </li>
  );
}
