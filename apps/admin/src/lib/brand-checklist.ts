/**
 * A brand's set-up checklist on /brands (ADMIN-UX-1). Pure: it reads the
 * brand record and two counts, and says what is done and what comes next.
 * It never changes anything; every row points to the place where that part
 * is done, with the checks that place already has.
 *
 * Order = the order a new pilot brand is set up in, so the first row that is
 * not done is the next step.
 */

import type { Brand } from "@/lib/brands";

export type CheckKey = "wallets" | "links" | "team" | "product" | "items" | "logo" | "card";

/**
 * done    — finished.
 * todo    — still to do; the first one is the next step.
 * unknown — could not be read (or staff are creating for another brand).
 * optional — not needed, and off.
 */
export type CheckState = "done" | "todo" | "unknown" | "optional";

export interface CheckRow {
  key: CheckKey;
  label: string;
  state: CheckState;
  /** One line: what is there, or what is missing. */
  note: string;
}

/** A product as the console's product list reports it; only these fields are read. */
export interface ProductSummary {
  id: string;
  name: string;
  businessId: string | null;
  status: string;
  version: number;
  itemsCount?: number;
}

export interface BrandExtras {
  /** Team members on the roster for this brand; null = the roster could not be read. */
  teamCount: number | null;
  /**
   * This brand's products; null = they could not be read. Also null while
   * staff are creating for a DIFFERENT brand: the product list is then
   * limited to that brand, so "none" would be wrong.
   */
  products: ProductSummary[] | null;
}

const filled = (v: string | null | undefined): boolean => typeof v === "string" && v.trim() !== "";

export function brandChecklist(brand: Brand, extras: BrandExtras): CheckRow[] {
  const wallets = [brand.treasuryWallet, brand.defaultMintRecipient].filter(filled).length;
  const links = [brand.returnUrl, brand.warrantyUrl, brand.repairUrl, brand.storeUrl].filter(
    filled,
  ).length;
  const hasDomains = brand.linkDomains.length > 0;
  const mine = extras.products?.filter((p) => p.businessId === brand.id) ?? null;
  const published = mine?.filter((p) => p.version > 0 && p.status !== "archived") ?? null;
  const items = mine?.reduce((sum, p) => sum + (p.itemsCount ?? 0), 0) ?? null;

  return [
    {
      key: "wallets",
      label: "Both wallets",
      state: wallets === 2 ? "done" : "todo",
      note:
        wallets === 2
          ? "Sales wallet and new-items wallet are set."
          : `${wallets} of 2 set. The brand cannot make or sell items without them. Check each address with the brand and a small test payment before saving it.`,
    },
    {
      key: "links",
      label: "After-sale links",
      state: hasDomains && links > 0 ? "done" : "todo",
      note: !hasDomains
        ? "No web domain saved yet, so the tap page shows no return, warranty, repair or shop button."
        : `${links} of 4 links saved on ${brand.linkDomains.join(", ")}.`,
    },
    {
      key: "team",
      label: "A team member for the brand",
      state: extras.teamCount === null ? "unknown" : extras.teamCount > 0 ? "done" : "todo",
      note:
        extras.teamCount === null
          ? "The team list could not be read."
          : extras.teamCount > 0
            ? `${extras.teamCount} ${extras.teamCount === 1 ? "person" : "people"} can sign in to the brand app.`
            : "Nobody from the brand can sign in yet. Add their Google email on the Team page.",
    },
    {
      key: "product",
      label: "A published product",
      state:
        mine === null || published === null ? "unknown" : published.length > 0 ? "done" : "todo",
      note:
        mine === null || published === null
          ? "Shown when you are creating for this brand or for no brand."
          : published.length > 0
            ? `${published.length} published.`
            : mine.length > 0
              ? `${mine.length} not published yet.`
              : "No product yet.",
    },
    {
      key: "items",
      label: "Items made",
      state: items === null ? "unknown" : items > 0 ? "done" : "todo",
      note:
        items === null
          ? "Shown when you are creating for this brand or for no brand."
          : items > 0
            ? `${items} made.`
            : "No items made yet.",
    },
    {
      key: "logo",
      label: "Logo",
      state: filled(brand.logoUrl) ? "done" : "todo",
      note: filled(brand.logoUrl)
        ? "Shown in the brand app."
        : "No logo yet. It shows in the brand app.",
    },
    {
      key: "card",
      label: "Card payments (optional)",
      state: brand.cardCheckout ? "done" : "optional",
      note: brand.cardCheckout
        ? "On, test mode."
        : "Off. Turn on when the brand's items should offer Card.",
    },
  ];
}

/** The next step: the first row still to do. Null when nothing is left. */
export function nextCheck(rows: readonly CheckRow[]): CheckRow | null {
  return rows.find((r) => r.state === "todo") ?? null;
}

/**
 * True only when every row that counts is done. A row that could not be read
 * ("unknown") is not done: a brand is never shown as set up on a guess.
 */
export function setupComplete(rows: readonly CheckRow[]): boolean {
  return rows.every((r) => r.state === "done" || r.state === "optional");
}

/** The rows that could not be read, for "could not be checked here" notes. */
export function unknownRows(rows: readonly CheckRow[]): CheckRow[] {
  return rows.filter((r) => r.state === "unknown");
}

/** Rows done out of the rows that count (optional rows that are off do not count). */
export function checklistProgress(rows: readonly CheckRow[]): { done: number; of: number } {
  const counted = rows.filter((r) => r.state !== "optional");
  return { done: counted.filter((r) => r.state === "done").length, of: counted.length };
}

/** The product list from /api/catalog-proxy/templates, or null when it is not one. */
export function parseProductSummaries(body: unknown): ProductSummary[] | null {
  if (typeof body !== "object" || body === null) return null;
  const list = (body as { templates?: unknown }).templates;
  if (!Array.isArray(list)) return null;
  const out: ProductSummary[] = [];
  for (const raw of list) {
    if (typeof raw !== "object" || raw === null) continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id === "") continue;
    out.push({
      id: r.id,
      name: typeof r.name === "string" && r.name !== "" ? r.name : r.id,
      businessId: typeof r.businessId === "string" ? r.businessId : null,
      status: typeof r.status === "string" ? r.status : "",
      version: typeof r.version === "number" ? r.version : 0,
      itemsCount: typeof r.itemsCount === "number" ? r.itemsCount : undefined,
    });
  }
  return out;
}

/** How many roster users belong to each brand, from /api/team-proxy; null when it is not a roster. */
export function countTeamByBrand(body: unknown): Map<string, number> | null {
  if (typeof body !== "object" || body === null) return null;
  const users = (body as { users?: unknown }).users;
  if (!Array.isArray(users)) return null;
  const counts = new Map<string, number>();
  for (const raw of users) {
    if (typeof raw !== "object" || raw === null) continue;
    const id = (raw as { businessId?: unknown }).businessId;
    if (typeof id === "string" && id !== "") counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export interface ActingNext {
  label: string;
  href: string;
}

/**
 * The next step shown in the "Creating for brand" banner. The product list
 * there is already limited to the acting brand. Null when it could not be
 * read, or when the user is already on that page.
 *
 *   no product yet         → add one in the Catalog
 *   none published         → open the first one to publish it
 *   published, no items    → make items from the first published one
 *   items made             → the Binding Station
 */
export function actingBrandNext(
  products: readonly ProductSummary[] | null,
  pathname: string,
): ActingNext | null {
  if (products === null) return null;
  const live = products.filter((p) => p.status !== "archived");
  const published = live.filter((p) => p.version > 0);
  const items = live.reduce((sum, p) => sum + (p.itemsCount ?? 0), 0);
  let next: ActingNext;
  if (live.length === 0) next = { label: "Add the first product", href: "/catalog" };
  else if (published.length === 0)
    next = { label: `Publish ${live[0].name}`, href: `/catalog/${encodeURIComponent(live[0].id)}` };
  else if (items === 0)
    next = {
      label: `Make items: ${published[0].name}`,
      href: `/catalog/${encodeURIComponent(published[0].id)}/batch`,
    };
  else next = { label: "Binding Station", href: "/station" };
  return pathname === next.href || pathname.startsWith(`${next.href}/`) ? null : next;
}
