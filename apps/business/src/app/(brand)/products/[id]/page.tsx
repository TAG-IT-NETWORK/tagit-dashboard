import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Box, ListChecks, Package } from "lucide-react";

import { ProductForm, PublishButton } from "@/components/product-form";
import { Panel, Pill, ProductPhoto } from "@/components/ui-kit";
import { SIGN_IN_PATH } from "@/lib/access";
import { itemStateWords, stateTally, type ItemState } from "@/lib/brand-items";
import {
  canEditProducts,
  canPublishProducts,
  FIELD_LABELS,
  listWords,
  parseProductId,
  PRODUCT_FIELDS,
  stateWords,
} from "@/lib/brand-product-form";
import { canMakeItems } from "@/lib/brand-make-items";
import { loadBrand } from "@/lib/brand-request";
import { getBrandProduct, getBrandProductItems } from "@/lib/brand-services";

export const metadata: Metadata = { title: "Product · TAG IT Business" };

const ITEM_TONE: Record<ItemState, "green" | "blue" | "amber" | "gray" | "red"> = {
  "for-sale": "blue",
  "with-customer": "green",
  ready: "gray",
  tagged: "gray",
  made: "gray",
  "being-made": "gray",
  flagged: "red",
  retired: "gray",
  unknown: "gray",
};

const PRODUCT_TONE = {
  draft: "gray",
  live: "green",
  "live-with-changes": "amber",
  archived: "gray",
} as const;

const SAVED_WORDS: Record<string, string> = {
  "1": "Saved.",
  published: "Published. This is now the live version.",
  "no-photo": "The product was created, but its photo could not be attached. Add it below.",
};

/** One product: view it, and edit or publish it when the role allows (TAP-T17). */
export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string | string[] }>;
}) {
  const [brand, { id }, query] = await Promise.all([loadBrand(), params, searchParams]);
  if (brand === null) redirect(SIGN_IN_PATH);
  const productId = parseProductId(id);
  // Another brand's product, a wrong id and a missing one all read the same.
  const product = productId !== null ? await getBrandProduct(brand.session, productId) : null;
  if (product === null) notFound();
  const items = await getBrandProductItems(brand.session, product.id, null);
  const tally = items.loaded ? stateTally(items.items) : [];

  const { role } = brand.session;
  const editable = canEditProducts(role) && product.state !== "archived";
  const publishable =
    canPublishProducts(role) && product.state !== "archived" && product.state !== "live";
  const saved = typeof query.saved === "string" ? SAVED_WORDS[query.saved] : undefined;

  const facts = [product.values.model, product.values.category, product.values.origin]
    .map((part) => part.trim())
    .filter((part) => part !== "" && part !== product.values.name);
  const makeLabel =
    canMakeItems(role) && (product.state === "live" || product.state === "live-with-changes")
      ? "Make items"
      : "Item runs";

  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href="/products" className="hover:text-foreground hover:underline">
          Products
        </Link>
        <span aria-hidden> / </span>
        <span className="text-foreground">{product.values.name}</span>
      </nav>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_1fr]">
        <ProductPhoto
          src={product.photoUrl}
          alt={product.values.name}
          className="aspect-square w-full rounded-2xl border"
        />
        <div className="flex flex-col gap-4">
          <div className="space-y-2">
            <Pill tone={PRODUCT_TONE[product.state]}>{stateWords(product.state)}</Pill>
            <h1 className="break-words text-3xl font-semibold tracking-tight">
              {product.values.name}
            </h1>
            {facts.length > 0 ? (
              <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>
            ) : null}
          </div>
          <p className="text-3xl font-semibold tabular-nums">
            {product.values.price ? `$${product.values.price}` : "No price yet"}
          </p>
          {product.values.description ? (
            <p className="line-clamp-5 max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-foreground/80">
              {product.values.description}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/products/${product.id}/items`}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <ListChecks aria-hidden className="h-4 w-4" /> Items
            </Link>
            <Link
              href={`/products/${product.id}/make`}
              className="inline-flex h-9 items-center gap-2 rounded-lg border bg-white px-3 text-sm font-medium hover:bg-muted"
            >
              <Box aria-hidden className="h-4 w-4" /> {makeLabel}
            </Link>
          </div>
          {tally.length > 0 ? (
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {tally.slice(0, 4).map((entry) => (
                <div key={entry.state} className="rounded-xl border p-3">
                  <dt className="text-xs text-muted-foreground">{itemStateWords(entry.state)}</dt>
                  <dd className="text-xl font-semibold tabular-nums">{entry.count}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {tally.length > 0 && items.next !== null ? (
            <p className="text-xs text-muted-foreground">
              Counted from the first {items.items.length} items. The Items page lists them all.
            </p>
          ) : null}
        </div>
      </div>

      {saved ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          {saved}
        </p>
      ) : null}

      {items.loaded && items.items.length > 0 ? (
        <Panel
          title="Items"
          description="Each item carries its own tag and page."
          action={
            <Link
              href={`/products/${product.id}/items`}
              className="text-xs font-medium text-brand hover:underline"
            >
              See all and sell
            </Link>
          }
        >
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[32rem] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-5 py-2 font-medium">Item</th>
                  <th className="px-5 py-2 font-medium">Status</th>
                  <th className="px-5 py-2 font-medium">Price</th>
                  <th className="px-5 py-2 font-medium">Last change</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.items.slice(0, 6).map((item) => (
                  <tr key={item.number}>
                    <td className="px-5 py-2.5">
                      <span className="flex items-center gap-2">
                        <Package aria-hidden className="h-4 w-4 text-muted-foreground" />
                        <span className="tabular-nums">{item.number}</span>
                        {item.serial ? (
                          <span className="text-xs text-muted-foreground">· {item.serial}</span>
                        ) : null}
                      </span>
                    </td>
                    <td className="px-5 py-2.5">
                      <Pill tone={ITEM_TONE[item.state]}>{itemStateWords(item.state)}</Pill>
                    </td>
                    <td className="px-5 py-2.5 tabular-nums">{item.price ?? "—"}</td>
                    <td className="px-5 py-2.5 text-muted-foreground">{item.changed ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      {product.state === "archived" ? (
        <p className="rounded-xl border p-4 text-sm text-muted-foreground">
          This product is archived and can no longer be changed.
        </p>
      ) : (
        <section className="space-y-3 rounded-2xl border bg-white p-5">
          <h2 className="font-semibold">Publishing</h2>
          <p className="text-sm text-muted-foreground">
            {product.missing.length > 0
              ? `Before it can be published, add: ${listWords(product.missing)}.`
              : product.state === "live"
                ? "The live version is up to date."
                : product.state === "live-with-changes"
                  ? "Shoppers still see the last published version. Publish to make your changes live."
                  : "Ready to publish. Until then nothing is shown to shoppers."}
          </p>
          {publishable && product.missing.length === 0 ? (
            <PublishButton
              productId={product.id}
              label={product.state === "draft" ? "Publish" : "Publish changes"}
            />
          ) : null}
          {!canPublishProducts(role) && product.state !== "live" ? (
            <p className="text-sm text-muted-foreground">A Manager of your brand publishes it.</p>
          ) : null}
        </section>
      )}

      {editable ? (
        <section className="max-w-2xl rounded-2xl border bg-white p-5">
          <h2 className="mb-4 font-semibold">Product details</h2>
          <ProductForm
            // A fresh form after each save, so it shows what was stored.
            key={`${product.id}:${JSON.stringify(product.values)}:${product.photoUrl ?? ""}`}
            productId={product.id}
            values={product.values}
            photoUrl={product.photoUrl}
          />
        </section>
      ) : (
        <dl className="max-w-2xl divide-y rounded-2xl border text-sm">
          {product.photoUrl ? (
            <div className="p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={product.photoUrl}
                alt="Product photo"
                referrerPolicy="no-referrer"
                className="h-32 w-32 rounded-lg border bg-muted object-contain p-1.5"
              />
            </div>
          ) : null}
          {PRODUCT_FIELDS.map((field) => (
            <div key={field} className="grid gap-1 p-4 sm:grid-cols-3">
              <dt className="text-muted-foreground">{FIELD_LABELS[field]}</dt>
              <dd className="whitespace-pre-wrap break-words sm:col-span-2">
                {product.values[field]
                  ? field === "price"
                    ? `$${product.values.price}`
                    : product.values[field]
                  : "Not set"}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
