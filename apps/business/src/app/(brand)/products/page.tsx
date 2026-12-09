import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";

import { PageHeader, Pill, ProductPhoto } from "@/components/ui-kit";
import { SIGN_IN_PATH } from "@/lib/access";
import { countWords, itemsWords, statusWords, type Product } from "@/lib/brand-catalog";
import { canEditProducts } from "@/lib/brand-product-form";
import { loadBrand, loadProducts } from "@/lib/brand-request";
import { getBrandProduct } from "@/lib/brand-services";
import { searchTerm } from "@/lib/search";

export const metadata: Metadata = { title: "Products · TAG IT Business" };

const STATUS_TONE: Record<Product["status"], "green" | "gray"> = {
  published: "green",
  draft: "gray",
  archived: "gray",
};

/** At most this many photos are read for one page of products. */
const PHOTO_READS = 24;

function matches(product: Product, term: string): boolean {
  if (!term) return true;
  const needle = term.toLowerCase();
  return [product.name, product.model, product.sku, product.category].some(
    (field) => typeof field === "string" && field.toLowerCase().includes(needle),
  );
}

function ProductCard({ product, photo }: { product: Product; photo: string | null }) {
  const details = [product.model, product.category]
    .filter((part): part is string => part !== null && part !== product.name)
    .join(" · ");
  return (
    <li>
      <Link
        href={`/products/${product.id}`}
        className="group flex h-full flex-col overflow-hidden rounded-2xl border bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-shadow hover:shadow-md"
      >
        <div className="relative">
          <ProductPhoto src={photo} alt={product.name} className="aspect-[4/3] w-full" />
          <span className="absolute left-3 top-3">
            <Pill tone={STATUS_TONE[product.status]}>{statusWords(product.status)}</Pill>
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-1 p-4">
          <h2 className="break-words font-medium group-hover:underline">{product.name}</h2>
          {details ? <p className="break-words text-sm text-muted-foreground">{details}</p> : null}
          <dl className="mt-auto flex items-end justify-between gap-4 pt-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Price</dt>
              <dd className="font-medium tabular-nums">{product.price ?? "Not set"}</dd>
            </div>
            <div className="text-right">
              <dt className="text-xs text-muted-foreground">Made</dt>
              <dd className="tabular-nums">{itemsWords(product.items)}</dd>
            </div>
          </dl>
          {product.sku ? <p className="text-xs text-muted-foreground">SKU {product.sku}</p> : null}
        </div>
      </Link>
    </li>
  );
}

/** The brand's own products (TAP-T17). Editors and Managers can add one. */
export default async function BrandProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  // Both reads start together: a slow services answer is waited for once.
  const [brand, list, query] = await Promise.all([loadBrand(), loadProducts(), searchParams]);
  if (brand === null || list === null) redirect(SIGN_IN_PATH);
  const canAdd = canEditProducts(brand.session.role);
  const term = searchTerm(query.q);
  const shown = list.products.filter((product) => matches(product, term));
  // Photos live on each product's own record.
  const details = await Promise.all(
    shown.slice(0, PHOTO_READS).map((product) => getBrandProduct(brand.session, product.id)),
  );
  const photoOf = new Map<string, string | null>(
    shown.slice(0, PHOTO_READS).map((product, i) => [product.id, details[i]?.photoUrl ?? null]),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products"
        description={
          !list.loaded
            ? "Your catalog."
            : term
              ? `${countWords(shown.length, "product matches", "products match")} “${term}”.`
              : `${countWords(list.products.length, "product", "products")} in ${brand.profile.name}'s catalog.`
        }
        actions={
          canAdd ? (
            <Link
              href="/products/new"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Plus aria-hidden className="h-4 w-4" /> New product
            </Link>
          ) : null
        }
      />

      {!list.loaded ? (
        <p role="alert" className="rounded-2xl border p-6 text-sm">
          Your products could not be loaded just now. Refresh the page in a moment.
        </p>
      ) : list.products.length === 0 ? (
        <p className="rounded-2xl border p-6 text-sm text-muted-foreground">
          {canAdd
            ? "No products yet. Add your first one with New product."
            : "No products yet. An Editor or Manager of your brand can add the first one."}
        </p>
      ) : shown.length === 0 ? (
        <p className="rounded-2xl border p-6 text-sm text-muted-foreground">
          No product matches “{term}”.{" "}
          <Link href="/products" className="font-medium text-brand hover:underline">
            Show all products
          </Link>
        </p>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              photo={photoOf.get(product.id) ?? null}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
