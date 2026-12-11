import { parseBusinessId } from "@/lib/acting-brand";
import { isValidBrandId } from "@/lib/brands";

/**
 * A brand or a product Ask TAG IT has drafted (ADMIN-AI-1). Shared by the
 * server and the browser, so it imports nothing that only runs on the server.
 *
 * A draft only fills a form on screen. Staff read it there and press the
 * form's own button (Add; Create draft, then Save), which sends exactly what
 * the form sends today and runs the checks it runs today.
 *
 * What a draft can hold is fixed here: a brand's name and ID; a product's
 * name and six text fields. There is no wallet, link, logo, price, photo,
 * team or role field, so none can be drafted or filled. Text that holds a
 * wallet, web or email address is refused too, so pasted text cannot slip
 * one into a name or a description. STRIDE addendum on the ADMIN-AI-1 task,
 * signed off 2026-12-11 (SEC-RESET-002 section 9, this flow only).
 */

export interface BrandDraft {
  kind: "brand";
  name: string;
  /** Permanent once the brand is added. */
  id: string;
}

export const PRODUCT_FIELDS = [
  "brand",
  "model",
  "sku",
  "category",
  "origin",
  "description",
] as const;
export type ProductField = (typeof PRODUCT_FIELDS)[number];

export interface ProductDraft {
  kind: "product";
  /** The brand staff were creating for when it was drafted. Never from the model. */
  forBrand: string;
  name: string;
  details: Partial<Record<ProductField, string>>;
}

export type Draft = BrandDraft | ProductDraft;

/** Longest text per field. Product caps sit under tagit-services' own (200; description 5000). */
export const BRAND_NAME_MAX = 120;
export const PRODUCT_NAME_MAX = 200;
export const FIELD_MAX: Record<ProductField, number> = {
  brand: 200,
  model: 200,
  sku: 200,
  category: 200,
  origin: 200,
  description: 2000,
};

/**
 * Characters a draft never holds: control characters (a line break only in
 * a description), and the invisible ones that can make text read differently
 * from what it is (zero-width, direction overrides, byte-order mark). Built
 * from code points so the source holds no invisible characters itself.
 */
const span = (from: number, to: number) =>
  `${String.fromCharCode(from)}-${String.fromCharCode(to)}`;
const HIDDEN = new RegExp(
  `[${span(0x00, 0x08)}${span(0x0b, 0x0c)}${span(0x0e, 0x1f)}${span(0x7f, 0x9f)}${span(0x200b, 0x200f)}${span(0x202a, 0x202e)}${span(0x2060, 0x2069)}${String.fromCharCode(0xfeff)}]`,
);
const LINE_BREAK = /[\r\n]/;

const WALLET = /0x[0-9a-fA-F]{40}/;
const WEB = /(https?:\/\/|www\.)\S/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;

export class DraftProblem extends Error {}

/** One text field, trimmed, or the problem with it in plain words. */
function readText(
  value: unknown,
  label: string,
  max: number,
  { required, multiline }: { required: boolean; multiline: boolean },
): string | undefined {
  if (value === undefined || value === null) {
    if (required) throw new DraftProblem(`The ${label} is missing.`);
    return undefined;
  }
  if (typeof value !== "string") throw new DraftProblem(`The ${label} must be text.`);
  const text = value.trim();
  if (text.length === 0) {
    if (required) throw new DraftProblem(`The ${label} is missing.`);
    return undefined;
  }
  if (text.length > max) throw new DraftProblem(`The ${label} is longer than ${max} characters.`);
  if (HIDDEN.test(text) || (!multiline && LINE_BREAK.test(text))) {
    throw new DraftProblem(`The ${label} holds characters a draft cannot hold.`);
  }
  if (WALLET.test(text) || WEB.test(text) || EMAIL.test(text)) {
    throw new DraftProblem(
      `The ${label} holds a wallet, web or email address. Drafts never hold one: leave it out. Staff set those in the console themselves.`,
    );
  }
  return text;
}

/** The fields given that are not allowed, so the refusal can name them. */
function extraKeys(input: Record<string, unknown>, allowed: readonly string[]): string[] {
  return Object.keys(input).filter((key) => !allowed.includes(key));
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DraftProblem("The draft must be an object.");
  }
  return value as Record<string, unknown>;
}

const BRAND_KEYS = ["name", "id"] as const;
const PRODUCT_KEYS = ["name", ...PRODUCT_FIELDS] as const;

/**
 * A brand draft from the model's input: name and ID only. Throws DraftProblem
 * for anything else. Whether the ID is already taken is checked by the caller,
 * which can read the brand list.
 */
export function checkBrandInput(raw: unknown): BrandDraft {
  const input = asRecord(raw);
  const extra = extraKeys(input, BRAND_KEYS);
  if (extra.length > 0) {
    throw new DraftProblem(
      `A brand draft holds only a name and an ID. Not allowed: ${extra.slice(0, 5).join(", ")}.`,
    );
  }
  const name = readText(input.name, "brand name", BRAND_NAME_MAX, {
    required: true,
    multiline: false,
  })!;
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!isValidBrandId(id)) {
    throw new DraftProblem(
      "The brand ID must be 2 to 63 characters: lowercase letters, digits and hyphens, starting with a letter or digit.",
    );
  }
  return { kind: "brand", name, id };
}

/**
 * A product draft from the model's input, for `forBrand` (the brand staff are
 * creating for, from the session; never from the input). Throws DraftProblem.
 */
export function checkProductInput(raw: unknown, forBrand: string): ProductDraft {
  const input = asRecord(raw);
  const extra = extraKeys(input, PRODUCT_KEYS);
  if (extra.length > 0) {
    throw new DraftProblem(
      `A product draft holds only a name, ${PRODUCT_FIELDS.join(", ")}. Not allowed: ${extra.slice(0, 5).join(", ")}.`,
    );
  }
  const name = readText(input.name, "product name", PRODUCT_NAME_MAX, {
    required: true,
    multiline: false,
  })!;
  const details: Partial<Record<ProductField, string>> = {};
  for (const field of PRODUCT_FIELDS) {
    const text = readText(input[field], field === "sku" ? "SKU" : field, FIELD_MAX[field], {
      required: false,
      multiline: field === "description",
    });
    if (text !== undefined) details[field] = text;
  }
  return { kind: "product", forBrand, name, details };
}

/**
 * A draft from the answer stream, or null when it is not exactly one of ours.
 * The stream comes from our own server, but a card is drawn only from a shape
 * we know, with the same checks, so a broken or padded draft is dropped.
 */
export function readDraft(value: unknown): Draft | null {
  try {
    const raw = asRecord(value);
    if (raw.kind === "brand") {
      if (extraKeys(raw, ["kind", ...BRAND_KEYS]).length > 0) return null;
      return checkBrandInput({ name: raw.name, id: raw.id });
    }
    if (raw.kind === "product") {
      if (extraKeys(raw, ["kind", "forBrand", "name", "details"]).length > 0) return null;
      const forBrand = parseBusinessId(raw.forBrand);
      if (forBrand === null) return null;
      const details = asRecord(raw.details ?? {});
      if ("name" in details) return null;
      return checkProductInput({ ...details, name: raw.name }, forBrand);
    }
    return null;
  } catch {
    return null;
  }
}

/** Plain words for a product field, for the card and the editor note. */
export const FIELD_WORDS: Record<ProductField, string> = {
  brand: "Brand",
  model: "Model",
  sku: "SKU",
  category: "Category",
  origin: "Origin",
  description: "Description",
};
