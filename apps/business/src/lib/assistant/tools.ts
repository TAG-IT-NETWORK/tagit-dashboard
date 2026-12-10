import type Anthropic from "@anthropic-ai/sdk";

import type { ProductStatus } from "@/lib/brand-catalog";
import { itemStateWords, ITEMS_PER_PAGE, type BrandItem, type ItemState } from "@/lib/brand-items";
import { saleStateWords, type BrandSale } from "@/lib/brand-numbers";
import {
  canMakeItems,
  MAX_ITEMS_PER_RUN,
  parseQuantity,
  parseRunFacts,
  takesRunFacts,
  type RunFactField,
} from "@/lib/brand-make-items";
import { parseProductId, type ProductState } from "@/lib/brand-product-form";
import {
  canSellItems,
  parseItemNumber,
  parseSalePrice,
  type SaleIntent,
} from "@/lib/brand-selling";
import {
  getBrandCustomers,
  getBrandProduct,
  getBrandProductItems,
  getBrandProducts,
  getBrandSales,
  getBrandSummary,
  getBrandTaps,
  getBrandTeam,
} from "@/lib/brand-services";
import type { BrandSession } from "@/lib/brand-session";
import { roleWords } from "@/lib/brand-view";
import { centsWords, countsAsSold, priceCents, salesInWindow } from "@/lib/dashboard";

import {
  dollars,
  itemCount,
  type MakeProposal,
  type Proposal,
  type SaleProposal,
} from "./proposal";

/**
 * Ask TAG IT's tools. SERVER ONLY.
 *
 * Every tool works on the SESSION's brand. None of them takes a brand, and a
 * brand named in the model's input is ignored: the reads are the same
 * brand-scoped calls the pages make, and tagit-services checks the brand on
 * every one of them again.
 *
 * Reads only. The propose_ tools change nothing: they check the request and
 * return a draft for a Manager to confirm (sale changes) or to set up and
 * start (a run of new items).
 */

type Tool = Anthropic.Beta.Messages.BetaTool;

export interface ToolOutcome {
  /** What the model reads back, as JSON text. */
  content: string;
  isError: boolean;
  /** One line for the panel, like "Checked your sales". */
  step: string;
  proposal: Proposal | null;
}

const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object" as const,
  properties,
  required,
  additionalProperties: false,
});

const ITEM = {
  type: "string",
  description: "The item's number, digits only, like 69.",
};
const PRICE = {
  type: "string",
  description: "A price in US dollars, like 449 or 449.50. From 0.01 to 1,000,000.",
};
const PRODUCT = {
  type: "string",
  description: "The product's id, from list_products.",
};
const STATES = [
  "being-made",
  "made",
  "tagged",
  "ready",
  "for-sale",
  "with-customer",
  "flagged",
  "retired",
] as const;

/**
 * The tool list. It is the same for every brand and every role, so the
 * request prefix it starts stays cacheable; the role is checked when a tool
 * runs. Inputs stream as they are written, so every one is checked here.
 */
export const ASSISTANT_TOOLS: Tool[] = [
  {
    name: "get_overview",
    description:
      "The brand at a glance: products, items by state, taps in the last 7 and 30 days, customers, and sales in the last 30 days. Start here for broad questions.",
    input_schema: object({}),
  },
  {
    name: "list_products",
    description:
      "Every product of the brand: id, name, whether it is published, its starting price and how many items were made.",
    input_schema: object({}),
  },
  {
    name: "get_product",
    description:
      "One product's details as the brand wrote them (name, model, SKU, category, origin, description, price), whether it is published, whether it has a photo, and what it still needs before it can be published.",
    input_schema: object({ product_id: PRODUCT }, ["product_id"]),
  },
  {
    name: "list_items",
    description:
      "The items made from one product: each item's number, the brand's serial, its state (being made, ready for sale, for sale, with a customer, reported...) and its price while on sale. Optionally only one state.",
    input_schema: object(
      {
        product_id: PRODUCT,
        state: {
          type: "string",
          enum: [...STATES],
          description: "Only items in this state.",
        },
      },
      ["product_id"],
    ),
  },
  {
    name: "find_item",
    description:
      "Find one item by its number among all the brand's products: which product it is, its state and its price while on sale.",
    input_schema: object({ item: ITEM }, ["item"]),
  },
  {
    name: "get_taps",
    description:
      "How owners tapped the brand's items: taps in the last 7 and 30 days, most tapped items, countries and cities, phones, which days and hours are busiest, and phones that came back. Counts only; nobody is identified.",
    input_schema: object({}),
  },
  {
    name: "list_sales",
    description:
      "The brand's most recent sales, newest first: item, product, price, how it was paid, its state and the date.",
    input_schema: object({
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 50,
        description: "How many sales, 1 to 50. Default 20.",
      },
    }),
  },
  {
    name: "get_customers",
    description: "How many people bought one of the brand's items, and how many bought again.",
    input_schema: object({}),
  },
  {
    name: "get_team",
    description:
      "How many people are on the brand's team, by role (Manager, Editor, View only). Managers only.",
    input_schema: object({}),
  },
  {
    name: "propose_put_on_sale",
    description:
      "Draft putting one item that is ready for sale on sale at a price. Changes nothing: a Manager confirms the draft in the app.",
    input_schema: object({ item: ITEM, price: PRICE }, ["item", "price"]),
  },
  {
    name: "propose_price_change",
    description:
      "Draft a new price for one item that is on sale now. Changes nothing: a Manager confirms the draft in the app.",
    input_schema: object({ item: ITEM, price: PRICE }, ["item", "price"]),
  },
  {
    name: "propose_take_off_sale",
    description:
      "Draft taking one item that is on sale now off sale. Changes nothing: a Manager confirms the draft in the app.",
    input_schema: object({ item: ITEM }, ["item"]),
  },
  {
    name: "propose_make_items",
    description:
      "Draft a run of new tagged items for one published product: how many (1 to 100; draft one run per product, and more runs for more than 100), and only for cosmetics products a lot code and the made-on and best-before days. Use it when the person asks in their own words to make items; a file or a list they pasted can give the products and numbers. Changes nothing: a Manager sets the run up and then starts it in the app. Items cannot be un-made.",
    input_schema: object(
      {
        product_id: { type: "string", description: "A product id from list_products." },
        quantity: {
          type: "integer",
          minimum: 1,
          maximum: MAX_ITEMS_PER_RUN,
          description: "How many items, 1 to 100.",
        },
        lot: { type: "string", description: "Cosmetics only: the lot code, one line." },
        made_on: { type: "string", description: "Cosmetics only: the day made, YYYY-MM-DD." },
        best_before: {
          type: "string",
          description: "Cosmetics only: the best-before day, YYYY-MM-DD.",
        },
      },
      ["product_id", "quantity"],
    ),
  },
].map((tool) => ({ ...tool, eager_input_streaming: true }));

export const TOOL_NAMES: ReadonlySet<string> = new Set(ASSISTANT_TOOLS.map((t) => t.name));

// ── Checking what the model sent ─────────────────────────────────────────────

class BadInput extends Error {}

function record(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new BadInput("The input must be an object.");
  }
  return input as Record<string, unknown>;
}

function itemInput(input: Record<string, unknown>): string {
  const raw = input.item;
  const text = typeof raw === "number" && Number.isSafeInteger(raw) ? String(raw) : raw;
  const number = parseItemNumber(typeof text === "string" ? text.trim().replace(/^#/, "") : null);
  if (number === null) throw new BadInput("item must be an item number, digits only, like 69.");
  return number;
}

/** Thousands commas only ("1,449.50"); a decimal comma ("449,50") is refused, never read as 44950. */
const THOUSANDS_RE = /^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/;

function priceInput(input: Record<string, unknown>): string {
  const raw = input.price;
  let text: string | null = null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    // A number with more than two decimals is refused, not rounded.
    const fixed = raw.toFixed(2);
    text = Math.abs(Number(fixed) - raw) < 1e-9 ? fixed : null;
  } else if (typeof raw === "string") {
    const typed = raw.trim().replace(/^\$\s*/, "");
    text = typed.includes(",")
      ? THOUSANDS_RE.test(typed)
        ? typed.replace(/,/g, "")
        : null
      : typed;
  }
  const price = parseSalePrice(text);
  if (price === null) {
    throw new BadInput("price must be in dollars from 0.01 to 1,000,000, like 449.50.");
  }
  return price;
}

function productInput(input: Record<string, unknown>): string {
  const id = parseProductId(typeof input.product_id === "string" ? input.product_id.trim() : null);
  if (id === null) throw new BadInput("product_id must be a product id from list_products.");
  return id;
}

// ── Plain words ──────────────────────────────────────────────────────────────

const PRODUCT_STATUS_WORDS: Record<ProductStatus, string> = {
  published: "Published",
  draft: "Draft, not published",
  archived: "Archived",
};

const PRODUCT_STATE_WORDS: Record<ProductState, string> = {
  draft: "Draft, not published",
  live: "Published",
  "live-with-changes": "Published, with changes not published yet",
  archived: "Archived",
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const LONG_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function dayOf(iso: string): string | null {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? LONG_DAY.format(new Date(at)) : null;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

const UNREADABLE = "This could not be read just now.";

function ok(step: string, data: unknown, proposal: Proposal | null = null): ToolOutcome {
  return { content: JSON.stringify(data), isError: false, step, proposal };
}

function fail(step: string, message: string): ToolOutcome {
  return { content: JSON.stringify({ error: message }), isError: true, step, proposal: null };
}

// ── Items across pages and products ──────────────────────────────────────────

/** Pages read per product: enough for a pilot catalog, bounded for cost. */
const MAX_PAGES = 4;

async function itemsOf(
  session: BrandSession,
  productId: string,
): Promise<{ loaded: boolean; items: BrandItem[]; more: boolean }> {
  const items: BrandItem[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await getBrandProductItems(session, productId, after);
    if (!result.loaded) return { loaded: page > 0, items, more: true };
    items.push(...result.items);
    if (result.next === null) return { loaded: true, items, more: false };
    after = result.next;
  }
  return { loaded: true, items, more: true };
}

interface Located {
  item: BrandItem;
  productId: string;
  productName: string;
}

type Lookup =
  | { kind: "found"; found: Located }
  | { kind: "not-found"; partial: boolean }
  | { kind: "unreadable" };

const AT_ONCE = 4;
const MAX_PRODUCTS = 40;

/** Find an item among the brand's own products, reading as little as possible. */
export async function locateItem(session: BrandSession, number: string): Promise<Lookup> {
  const list = await getBrandProducts(session);
  if (!list.loaded) return { kind: "unreadable" };
  const products = list.products.filter((p) => p.items !== 0).slice(0, MAX_PRODUCTS);
  let partial = list.products.filter((p) => p.items !== 0).length > MAX_PRODUCTS;
  for (let i = 0; i < products.length; i += AT_ONCE) {
    const batch = products.slice(i, i + AT_ONCE);
    const pages = await Promise.all(batch.map((p) => itemsOf(session, p.id)));
    for (let j = 0; j < batch.length; j++) {
      const page = pages[j]!;
      const product = batch[j]!;
      if (!page.loaded || page.more) partial = true;
      const item = page.items.find((it) => it.number === number);
      if (item)
        return { kind: "found", found: { item, productId: product.id, productName: product.name } };
    }
  }
  return { kind: "not-found", partial };
}

// ── The tools ────────────────────────────────────────────────────────────────

async function getOverview(session: BrandSession, now: Date): Promise<ToolOutcome> {
  const step = "Looked over your brand";
  const [products, counts, taps, customers, sales] = await Promise.all([
    getBrandProducts(session),
    getBrandSummary(session),
    getBrandTaps(session),
    getBrandCustomers(session),
    getBrandSales(session),
  ]);
  const month = sales ? salesInWindow(sales.sales, 30, now) : null;
  return ok(step, {
    products: products.loaded
      ? {
          total: products.products.length,
          published: products.products.filter((p) => p.status === "published").length,
          drafts: products.products.filter((p) => p.status === "draft").length,
        }
      : UNREADABLE,
    items: counts
      ? {
          total: counts.items,
          forSale: counts.forSale,
          withCustomers: counts.withCustomers,
          reported: counts.flagged,
        }
      : UNREADABLE,
    taps: taps ? { last7Days: taps.taps7, last30Days: taps.taps30 } : UNREADABLE,
    customers: customers
      ? { buyers: customers.buyers, boughtAgain: customers.repeatBuyers }
      : UNREADABLE,
    salesLast30Days: month
      ? {
          count: month.count,
          total: centsWords(month.cents),
          note:
            sales && sales.next !== null
              ? "Counted from the 50 most recent sales only."
              : undefined,
        }
      : UNREADABLE,
  });
}

async function listProducts(session: BrandSession): Promise<ToolOutcome> {
  const step = "Read your products";
  const list = await getBrandProducts(session);
  if (!list.loaded) return fail(step, UNREADABLE);
  return ok(step, {
    products: list.products.slice(0, 100).map((p) => ({
      id: p.id,
      name: clip(p.name, 120),
      status: PRODUCT_STATUS_WORDS[p.status],
      startingPrice: p.price,
      itemsMade: p.items,
      model: p.model,
      sku: p.sku,
      category: p.category,
    })),
    more: list.products.length > 100,
  });
}

async function getProduct(
  session: BrandSession,
  input: Record<string, unknown>,
): Promise<ToolOutcome> {
  const step = "Opened a product";
  const id = productInput(input);
  const product = await getBrandProduct(session, id);
  if (product === null) return fail(step, "No product of this brand has that id.");
  const v = product.values;
  const start = parseSalePrice(v.price);
  return ok(`Opened ${clip(v.name || "a product", 40)}`, {
    id: product.id,
    name: clip(v.name, 200),
    model: v.model || null,
    sku: v.sku || null,
    category: v.category || null,
    origin: v.origin || null,
    description: v.description ? clip(v.description, 800) : null,
    startingPrice: start !== null ? dollars(start) : null,
    status: PRODUCT_STATE_WORDS[product.state],
    hasPhoto: product.photoUrl !== null,
    stillNeededToPublish: product.missing,
  });
}

async function listItems(
  session: BrandSession,
  input: Record<string, unknown>,
): Promise<ToolOutcome> {
  const step = "Read the items of a product";
  const id = productInput(input);
  const state = input.state;
  if (state !== undefined && !(STATES as readonly unknown[]).includes(state)) {
    throw new BadInput(`state must be one of: ${STATES.join(", ")}.`);
  }
  const product = await getBrandProduct(session, id);
  if (product === null) return fail(step, "No product of this brand has that id.");
  const all = await itemsOf(session, id);
  if (!all.loaded) return fail(step, UNREADABLE);
  const byState: Record<string, number> = {};
  for (const item of all.items) {
    const words = itemStateWords(item.state);
    byState[words] = (byState[words] ?? 0) + 1;
  }
  const chosen = state === undefined ? all.items : all.items.filter((i) => i.state === state);
  return ok(`Read the items of ${clip(product.values.name || "a product", 40)}`, {
    product: clip(product.values.name, 120),
    countsByState: byState,
    items: chosen.slice(0, 100).map((i) => ({
      item: i.number,
      serial: i.serial,
      state: itemStateWords(i.state),
      price: i.price,
      lastChanged: i.changed,
    })),
    note:
      all.more || chosen.length > 100
        ? `Only the first ${Math.min(chosen.length, 100)} items are listed; the Items page has them all.`
        : undefined,
  });
}

async function findItem(
  session: BrandSession,
  input: Record<string, unknown>,
): Promise<ToolOutcome> {
  const number = itemInput(input);
  const step = `Looked up item ${number}`;
  const lookup = await locateItem(session, number);
  if (lookup.kind === "unreadable") return fail(step, UNREADABLE);
  if (lookup.kind === "not-found") {
    return fail(
      step,
      lookup.partial
        ? `Item ${number} was not found among the items that could be checked. Some products have more items than can be looked through here; the Items page lists them all.`
        : `No item of this brand has the number ${number}.`,
    );
  }
  const { item, productId, productName } = lookup.found;
  return ok(step, {
    item: item.number,
    serial: item.serial,
    productId,
    product: clip(productName, 120),
    state: itemStateWords(item.state),
    price: item.price,
    lastChanged: item.changed,
  });
}

function busiestHours(byHour: number[]): string[] {
  return byHour
    .map((taps, hour) => ({ taps, hour }))
    .filter((h) => h.taps > 0)
    .sort((a, b) => b.taps - a.taps || a.hour - b.hour)
    .slice(0, 3)
    .map((h) => `${String(h.hour).padStart(2, "0")}:00 (${h.taps} taps)`);
}

async function getTaps(session: BrandSession): Promise<ToolOutcome> {
  const step = "Read your taps";
  const taps = await getBrandTaps(session);
  if (taps === null) return fail(step, UNREADABLE);
  const base = {
    last7Days: taps.taps7,
    last30Days: taps.taps30,
    linksReused: { last7Days: taps.usedLinks7, last30Days: taps.usedLinks30 },
    mostTappedItems: taps.topItems.slice(0, 10).map((t) => ({
      item: t.item,
      product: t.name,
      taps: t.taps,
    })),
    topCountries: taps.topCountries.slice(0, 10),
    countedSince: "28 November 2026",
    note: taps.capped
      ? "There were more taps than one summary counts; these are the most recent."
      : undefined,
  };
  if (!taps.detailsKnown) return ok(step, base);
  return ok(step, {
    ...base,
    topCities: taps.topCities.slice(0, 10),
    phones: taps.phones,
    differentPhones: { last7Days: taps.distinctPhones7, last30Days: taps.distinctPhones30 },
    phonesThatCameBack30Days: taps.returningPhones30,
    itemsTappedAgain30Days: taps.itemsTappedAgain30,
    byWeekday: Object.fromEntries(WEEKDAYS.map((day, i) => [day, taps.byWeekday[i] ?? 0])),
    busiestHours: busiestHours(taps.byHour),
    hoursAre: "the shopper's own local time",
  });
}

function saleRow(sale: BrandSale) {
  return {
    item: sale.item,
    product: sale.name,
    price: priceCents(sale.price) > 0 ? centsWords(priceCents(sale.price)) : null,
    paid: sale.method === "card" ? "Card" : "Paid another way",
    state: saleStateWords(sale.state),
    countsAsSold: countsAsSold(sale),
    date: dayOf(sale.at),
  };
}

async function listSales(
  session: BrandSession,
  input: Record<string, unknown>,
): Promise<ToolOutcome> {
  const step = "Checked your sales";
  const raw = input.limit;
  if (
    raw !== undefined &&
    !(Number.isInteger(raw) && (raw as number) >= 1 && (raw as number) <= 50)
  ) {
    throw new BadInput("limit must be a whole number from 1 to 50.");
  }
  const limit = (raw as number | undefined) ?? 20;
  const page = await getBrandSales(session);
  if (page === null) return fail(step, UNREADABLE);
  return ok(step, {
    sales: page.sales.slice(0, limit).map(saleRow),
    olderSalesExist: page.next !== null || page.sales.length > limit,
  });
}

async function getCustomers(session: BrandSession): Promise<ToolOutcome> {
  const step = "Counted your customers";
  const customers = await getBrandCustomers(session);
  if (customers === null) return fail(step, UNREADABLE);
  return ok(step, { buyers: customers.buyers, boughtAgain: customers.repeatBuyers });
}

async function getTeam(session: BrandSession): Promise<ToolOutcome> {
  const step = "Counted your team";
  if (session.role !== "admin") {
    return fail(step, "Only a Manager can see the team. Tell the person to ask a Manager.");
  }
  const team = await getBrandTeam(session);
  if (team === null) return fail(step, UNREADABLE);
  const byRole: Record<string, number> = {};
  for (const member of team) {
    const words = roleWords(member.role);
    byRole[words] = (byRole[words] ?? 0) + 1;
  }
  return ok(step, {
    people: team.length,
    byRole,
    note: "Names and emails are on the Team page.",
  });
}

const NEEDED: Record<SaleIntent, { state: ItemState; problem: (s: string) => string }> = {
  list: {
    state: "ready",
    problem: (s) => `Only an item that is ready for sale can be put on sale. This item is: ${s}.`,
  },
  reprice: {
    state: "for-sale",
    problem: (s) => `Only an item that is on sale can get a new price. This item is: ${s}.`,
  },
  delist: {
    state: "for-sale",
    problem: (s) => `Only an item that is on sale can be taken off sale. This item is: ${s}.`,
  },
};

async function propose(
  session: BrandSession,
  intent: SaleIntent,
  input: Record<string, unknown>,
): Promise<ToolOutcome> {
  const number = itemInput(input);
  const price = intent === "delist" ? null : priceInput(input);
  // A refused draft reads "Checked", never "Drafted": no card follows it.
  const step = `Checked item ${number}`;
  if (!canSellItems(session.role)) {
    return fail(
      step,
      "Only a Manager can change what is on sale. Nothing was drafted. Tell the person to ask a Manager of their brand.",
    );
  }
  const lookup = await locateItem(session, number);
  if (lookup.kind === "unreadable") return fail(step, UNREADABLE);
  if (lookup.kind === "not-found") {
    return fail(step, `No item numbered ${number} was found for this brand. Nothing was drafted.`);
  }
  const { item, productId, productName } = lookup.found;
  const needed = NEEDED[intent];
  if (item.state !== needed.state) {
    return fail(step, `${needed.problem(itemStateWords(item.state))} Nothing was drafted.`);
  }
  if (
    intent === "reprice" &&
    item.price !== null &&
    price !== null &&
    item.price === dollars(price)
  ) {
    return fail(step, `Item ${number} is already on sale at ${item.price}. Nothing was drafted.`);
  }
  const proposal: SaleProposal = {
    intent,
    item: number,
    productId,
    productName: clip(productName, 120),
    price,
    currentPrice: item.price,
  };
  return ok(
    `Drafted a change to item ${number}`,
    {
      drafted: true,
      change: proposal,
      nothingChangedYet: "This is a draft card shown under your answer. Nothing has changed.",
    },
    proposal,
  );
}

const FACT_INPUTS: Record<RunFactField, string> = {
  lot: "lot",
  madeOn: "made_on",
  bestBefore: "best_before",
};

/** 1 to 100, as a whole number or its digits; anything else is refused. */
function quantityInput(input: Record<string, unknown>): number {
  const raw = input.quantity;
  const text = typeof raw === "number" && Number.isSafeInteger(raw) ? String(raw) : raw;
  const quantity = parseQuantity(typeof text === "string" ? text.trim() : null);
  if (quantity === null) {
    throw new BadInput(
      `quantity must be a whole number from 1 to ${MAX_ITEMS_PER_RUN}. For more, draft more runs.`,
    );
  }
  return quantity;
}

/**
 * Draft a run of new items. Checks what the Make items page checks before a
 * run is set up (prepareItems in products/make-actions.ts): a Manager, a
 * product of this brand that is published, 1 to 100 items, and a lot and
 * dates only for a product that keeps them. Sets nothing up.
 */
async function proposeRun(
  session: BrandSession,
  input: Record<string, unknown>,
): Promise<ToolOutcome> {
  const id = productInput(input);
  const quantity = quantityInput(input);
  // A refused draft reads "Checked", never "Drafted": no card follows it.
  const step = `Checked a run of ${itemCount(quantity)}`;
  if (!canMakeItems(session.role)) {
    return fail(
      step,
      "Only a Manager can make items. Nothing was drafted. Tell the person to ask a Manager of their brand.",
    );
  }
  const product = await getBrandProduct(session, id);
  if (product === null) {
    return fail(step, "No product of this brand has that id. Nothing was drafted.");
  }
  const name = clip(product.values.name || "this product", 120);
  if (product.state !== "live" && product.state !== "live-with-changes") {
    return fail(
      step,
      `${name} is not published yet, and items can only be made for a published product. Nothing was drafted.`,
    );
  }

  const given = (field: RunFactField): unknown => input[FACT_INPUTS[field]];
  const named = (Object.keys(FACT_INPUTS) as RunFactField[]).some((field) => {
    const value = given(field);
    return typeof value === "string" && value.trim() !== "";
  });
  let facts = null;
  if (takesRunFacts(product.publishedCategory)) {
    const parsed = parseRunFacts(given);
    if (!parsed.ok) {
      const problems = Object.entries(parsed.errors).map(
        ([field, words]) => `${FACT_INPUTS[field as RunFactField]}: ${words}`,
      );
      return fail(step, `${problems.join(" ")} Nothing was drafted.`);
    }
    facts = parsed.facts;
  }

  const proposal: MakeProposal = {
    kind: "make",
    productId: product.id,
    productName: name,
    quantity,
    facts,
    factsLeftOut: facts === null && named && !takesRunFacts(product.publishedCategory),
  };
  return ok(
    `Drafted a run of ${itemCount(quantity)} of ${clip(name, 40)}`,
    {
      drafted: true,
      run: { product: name, quantity, ...(facts ?? {}) },
      ...(proposal.factsLeftOut
        ? { leftOut: "Lot and dates are kept only for cosmetics products, so they were left out." }
        : {}),
      nothingChangedYet:
        "This is a draft card shown under your answer. Nothing is set up or made until a Manager presses Set up and then Start. Items cannot be un-made.",
    },
    proposal,
  );
}

/**
 * Run one tool for the session's brand. Never throws: a bad input or a
 * failed read comes back as an error result the model can explain.
 */
export async function runTool(
  session: BrandSession,
  name: string,
  rawInput: unknown,
  now = new Date(),
): Promise<ToolOutcome> {
  try {
    const input = record(rawInput);
    switch (name) {
      case "get_overview":
        return await getOverview(session, now);
      case "list_products":
        return await listProducts(session);
      case "get_product":
        return await getProduct(session, input);
      case "list_items":
        return await listItems(session, input);
      case "find_item":
        return await findItem(session, input);
      case "get_taps":
        return await getTaps(session);
      case "list_sales":
        return await listSales(session, input);
      case "get_customers":
        return await getCustomers(session);
      case "get_team":
        return await getTeam(session);
      case "propose_put_on_sale":
        return await propose(session, "list", input);
      case "propose_price_change":
        return await propose(session, "reprice", input);
      case "propose_take_off_sale":
        return await propose(session, "delist", input);
      case "propose_make_items":
        return await proposeRun(session, input);
      default:
        return fail("Tried an unknown tool", `There is no tool named ${clip(name, 60)}.`);
    }
  } catch (err) {
    if (err instanceof BadInput) return fail("Checked a request", err.message);
    return fail("Tried a lookup", UNREADABLE);
  }
}
