/**
 * Pure /catalog template logic (META-T33) — no fetch, no React, fully
 * unit-tested. Runs identically in server components, route handlers and the
 * browser.
 */

import type {
  TemplateAttribute,
  TemplateDto,
  TemplateItemRow,
  TemplateStatus,
  TemplateVersionDto,
} from "./template-types";

/** Mirror of tagit-services TEMPLATE_ID_RE (template-router.ts). */
export const TEMPLATE_ID_RE = /^tpl_[0-9A-Za-z]{1,64}$/;
/** Mirror of tagit-services PROPAGATE_JOB_ID_RE (template-router.ts). */
export const PROPAGATE_JOB_ID_RE = /^pjob_[0-9A-Za-z]{1,64}$/;

// ──────────────────────────────────────────────
// Role seam (REQ-S-16 / SHARED actor contract)
// ──────────────────────────────────────────────

export type CatalogRole = "admin" | "editor" | "viewer";

/**
 * Write gate for the catalog surface: viewers are read-only. META-T32 landed
 * the admin session + roster roles, so `null` now means "unauthenticated or
 * not enrolled in admin_users" and FAILS CLOSED (pre-T32 it kept writes
 * enabled to avoid dead-locking the console before any session existed).
 * Publishing is stricter still — admin only, see canPublishCatalog.
 */
export function canMutateCatalog(role: CatalogRole | null): boolean {
  return role === "editor" || role === "admin";
}

/**
 * Publish gate (META-T32 role map: publish/prices are admin-level). Editors
 * (dashboard `operator` role) may edit drafts, media and overrides; only
 * admins may snapshot a working copy into a live template version.
 */
export function canPublishCatalog(role: CatalogRole | null): boolean {
  return role === "admin";
}

// ──────────────────────────────────────────────
// Status chip
// ──────────────────────────────────────────────

export interface StatusStyle {
  label: string;
  /** Tailwind classes for the chip (theme tokens only, light/dark safe). */
  className: string;
}

const STATUS_STYLES: Record<TemplateStatus, StatusStyle> = {
  draft: { label: "Draft", className: "bg-secondary text-secondary-foreground" },
  published: { label: "Published", className: "bg-green-500/15 text-green-500" },
  archived: { label: "Archived", className: "bg-muted text-muted-foreground line-through" },
};

export function templateStatusStyle(status: string): StatusStyle {
  return (
    STATUS_STYLES[status as TemplateStatus] ?? {
      label: status,
      className: "bg-muted text-muted-foreground",
    }
  );
}

// ──────────────────────────────────────────────
// Money formatting (string/bigint math only — mirrors services src/lib/currency.ts)
// ──────────────────────────────────────────────

/** Mirror of services CURRENCY_EXPONENTS (subset used for display). */
export const CURRENCY_EXPONENTS: Readonly<Record<string, number>> = {
  JPY: 0,
  KRW: 0,
  VND: 0,
  KWD: 3,
  BHD: 3,
  OMR: 3,
  JOD: 3,
  TND: 3,
  USD: 2,
  EUR: 2,
  GBP: 2,
  CHF: 2,
  CAD: 2,
  AUD: 2,
  CNY: 2,
  HKD: 2,
  SGD: 2,
};

function minorToDecimalString(amount: bigint, exponent: number): string {
  const digits = amount.toString();
  if (exponent === 0) return digits;
  const padded = digits.padStart(exponent + 1, "0");
  const cut = padded.length - exponent;
  return `${padded.slice(0, cut)}.${padded.slice(cut)}`;
}

/**
 * "22500000" (usdc-6 minor units, serializeTemplate shape) → "$22.50".
 * Mirrors services formatUsdcDisplay: round half-up to cents. Returns null
 * for null/malformed input.
 */
export function formatUsdc6Display(priceUsdc6: string | null | undefined): string | null {
  if (priceUsdc6 === null || priceUsdc6 === undefined) return null;
  if (!/^\d{1,30}$/.test(priceUsdc6)) return null;
  const cents = (BigInt(priceUsdc6) + 5000n) / 10000n;
  return `$${minorToDecimalString(cents, 2)}`;
}

/**
 * "22500000" → "22.5" — usdc-6 minor units back to the decimal-string input
 * format parseUsdcString accepts (trailing zeros trimmed, integer amounts
 * lose the dot). Null/malformed → "" (empty input field).
 */
export function usdc6ToDecimalInput(priceUsdc6: string | null | undefined): string {
  if (priceUsdc6 === null || priceUsdc6 === undefined || !/^\d{1,30}$/.test(priceUsdc6)) return "";
  const raw = minorToDecimalString(BigInt(priceUsdc6), 6);
  const [whole, fraction = ""] = raw.split(".");
  const trimmed = fraction.replace(/0+$/, "");
  return trimmed === "" ? whole : `${whole}.${trimmed}`;
}

/** MSRP minor units + ISO code → "1 200.00 USD"-style display (null when unset). */
export function formatMsrpDisplay(
  amount: number | null | undefined,
  currency: string | null | undefined,
): string | null {
  if (amount === null || amount === undefined || !currency) return null;
  if (!Number.isInteger(amount) || amount < 0) return null;
  const exponent = CURRENCY_EXPONENTS[currency];
  if (exponent === undefined) return null;
  return `${minorToDecimalString(BigInt(amount), exponent)} ${currency}`;
}

// ──────────────────────────────────────────────
// Working-copy vs published-snapshot drift
// ──────────────────────────────────────────────

/**
 * Client-side mirror of services buildTemplateSnapshot()
 * (src/catalog/template-snapshot.ts) — maps the working copy onto the exact
 * shape stored in template_versions.snapshot so the two can be deep-compared.
 */
export function workingCopySnapshot(t: TemplateDto): Record<string, unknown> {
  return {
    name: t.name,
    brand: t.brand,
    model: t.model,
    sku: t.sku,
    category: t.category,
    origin: t.origin,
    description: t.description,
    attributes: t.attributes,
    priceUsdc6: t.priceUsdc6,
    msrpAmount: t.msrpAmount,
    msrpCurrency: t.msrpCurrency,
    slug: t.slug,
    // Facts join the snapshot only when the template has some (TAP-T09), so
    // a template without facts still compares equal to a snapshot published
    // before facts existed.
    ...(t.facts !== null && t.facts !== undefined ? { facts: t.facts } : {}),
  };
}

export function deepJsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepJsonEqual(v, b[i]));
  }
  if (
    typeof a === "object" &&
    a !== null &&
    typeof b === "object" &&
    b !== null &&
    !Array.isArray(a) &&
    !Array.isArray(b)
  ) {
    const ak = Object.keys(a as Record<string, unknown>);
    const bk = Object.keys(b as Record<string, unknown>);
    return (
      ak.length === bk.length &&
      ak.every(
        (k) =>
          k in (b as Record<string, unknown>) &&
          deepJsonEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
      )
    );
  }
  return false;
}

export interface PublishState {
  /** Highest published snapshot version (0 = never published). */
  latestVersion: number;
  /** Working copy differs from the latest published snapshot (fork drift). */
  workingDirty: boolean;
  /**
   * Items-drift signal for the Items tab banner:
   *  - "none"   — never published: nothing to drift against.
   *  - "info"   — one published version; items adopted since publish are
   *               current, but propagation state is unknowable over the
   *               shipped HTTP surface (no per-item template linkage).
   *  - "behind" — a REPUBLISH happened (≥2 versions): every item adopted
   *               before the latest publish renders an older snapshot until
   *               an explicit propagate runs.
   */
  itemsDrift: "none" | "info" | "behind";
}

export function computePublishState(
  template: TemplateDto,
  versions: TemplateVersionDto[],
): PublishState {
  const latestVersion = versions.reduce((max, v) => Math.max(max, v.version), 0);
  const latest = versions.find((v) => v.version === latestVersion);
  const workingDirty =
    latest !== undefined && !deepJsonEqual(workingCopySnapshot(template), latest.snapshot);
  const itemsDrift = latestVersion === 0 ? "none" : latestVersion >= 2 ? "behind" : "info";
  return { latestVersion, workingDirty, itemsDrift };
}

// ──────────────────────────────────────────────
// What a template needs before publishing and minting (TAP-T19)
// ──────────────────────────────────────────────

/**
 * The parts a template must carry before it can be published, and before
 * items can be minted from it. Mirror of tagit-services
 * src/catalog/template-readiness.ts, which is the enforcement point: an
 * item's public record needs every one of them, and an item minted in a batch
 * gets them only from its template. The console checks them too so the user
 * sees what is missing before pressing a button, not after.
 */
export const TEMPLATE_PARTS = [
  "name",
  "brand",
  "model",
  "sku",
  "category",
  "origin",
  "description",
  "photo",
] as const;

export type TemplatePart = (typeof TEMPLATE_PARTS)[number];

/** Each part under the name the editor gives it. */
export const TEMPLATE_PART_LABELS: Readonly<Record<TemplatePart, string>> = {
  name: "Name",
  brand: "Brand",
  model: "Model",
  sku: "SKU",
  category: "Category",
  origin: "Origin",
  description: "Description",
  photo: "A photo",
};

/** Where in the editor each part is filled in. */
export const TEMPLATE_PART_TAB: Readonly<Record<TemplatePart, "Details" | "Media">> = {
  name: "Details",
  brand: "Details",
  model: "Details",
  sku: "Details",
  category: "Details",
  origin: "Details",
  description: "Details",
  photo: "Media",
};

/**
 * A photo counts only when it is one the services side lifts into an item's
 * record: a media:hero or media:gallery row holding an address of our own
 * media pipeline (services template-snapshot.ts, contentAddressedMediaRe).
 * The Media tab writes nothing else.
 */
const PIPELINE_PHOTO_RE =
  /^https:\/\/media\.tagit\.network\/i\/[0-9a-f]{64}\/[A-Za-z0-9_-]+\.webp$/;
const PHOTO_TRAITS = new Set(["media:hero", "media:gallery"]);

function hasPipelinePhoto(attributes: unknown): boolean {
  if (!Array.isArray(attributes)) return false;
  return attributes.some((row) => {
    if (typeof row !== "object" || row === null) return false;
    const { trait_type, value } = row as { trait_type?: unknown; value?: unknown };
    return (
      typeof trait_type === "string" &&
      PHOTO_TRAITS.has(trait_type) &&
      typeof value === "string" &&
      PIPELINE_PHOTO_RE.test(value)
    );
  });
}

function isFilled(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/** The keys a working copy (TemplateDto) and a published snapshot share. */
export interface TemplatePartsSource {
  name?: unknown;
  brand?: unknown;
  model?: unknown;
  sku?: unknown;
  category?: unknown;
  origin?: unknown;
  description?: unknown;
  attributes?: unknown;
}

/**
 * The parts still missing, in TEMPLATE_PARTS order. Takes the working copy
 * (TemplateDto) or a published snapshot: both carry these keys under the same
 * names. A value of nothing but spaces counts as missing.
 */
export function templateGaps(source: TemplatePartsSource): TemplatePart[] {
  const present: Record<TemplatePart, boolean> = {
    name: isFilled(source.name),
    brand: isFilled(source.brand),
    model: isFilled(source.model),
    sku: isFilled(source.sku),
    category: isFilled(source.category),
    origin: isFilled(source.origin),
    description: isFilled(source.description),
    photo: hasPipelinePhoto(source.attributes),
  };
  return TEMPLATE_PARTS.filter((part) => !present[part]);
}

/** "Brand", "Brand and a photo", "Brand, Model and a photo". */
export function listTemplateParts(parts: readonly TemplatePart[]): string {
  const words = parts.map((part, i) => {
    const label = TEMPLATE_PART_LABELS[part];
    // Mid-sentence, "A photo" reads as "a photo".
    return i > 0 && part === "photo" ? label.toLowerCase() : label;
  });
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * Whether items can be minted from a template: it has a published version,
 * and the LATEST one — the one a mint reads — is complete. Mirror of the
 * services mintReadiness().
 */
export interface MintReadiness {
  published: boolean;
  /** Parts the latest published version misses. Empty when not published. */
  missing: TemplatePart[];
}

export function mintReadiness(versions: readonly TemplateVersionDto[]): MintReadiness {
  if (versions.length === 0) return { published: false, missing: [] };
  const latest = versions.reduce((newest, v) => (v.version > newest.version ? v : newest));
  return { published: true, missing: templateGaps(latest.snapshot) };
}

// ──────────────────────────────────────────────
// Template-items enumeration page (WB-05)
// ──────────────────────────────────────────────

function readItemString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Map one GET /api/v1/admin/templates/:id/items entry (services admin-list.ts
 * CatalogListItem) onto an Items-table row. Malformed entries return null and
 * are dropped rather than corrupting the table.
 */
export function readTemplateItemRow(raw: unknown): TemplateItemRow | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const tokenId =
    typeof item.tokenId === "string"
      ? item.tokenId
      : typeof item.tokenId === "number"
        ? String(item.tokenId)
        : null;
  if (tokenId === null || !/^\d+$/.test(tokenId)) return null;
  const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
  return {
    tokenId,
    name: readItemString(item.name),
    serial: readItemString(item.serial),
    lifecycle: readItemString(item.lifecycle),
    templateVersion: num(item.templateVersion),
    bound: item.bound === true,
    restricted: item.visibility === "restricted",
    anchoredVersion: num(item.anchoredVersion),
    latestVersion: num(item.latestVersion),
    anchorStatus: readItemString(item.anchorStatus),
    drift: item.drift === true,
    needsProductInfo: item.needsProductInfo === true,
  };
}

/**
 * Parse one enumeration-page envelope ({ok, items, nextCursor}) into rows +
 * cursor. Null = the body is not a page at all (surface the error instead).
 */
export function readTemplateItemsPage(
  body: unknown,
): { rows: TemplateItemRow[]; nextCursor: string | null } | null {
  if (typeof body !== "object" || body === null) return null;
  const env = body as { ok?: unknown; items?: unknown; nextCursor?: unknown };
  if (env.ok !== true || !Array.isArray(env.items)) return null;
  const rows = env.items.map(readTemplateItemRow).filter((r): r is TemplateItemRow => r !== null);
  return {
    rows,
    nextCursor: typeof env.nextCursor === "string" ? env.nextCursor : null,
  };
}

/**
 * WB-05 drift banner input: enumerated items still rendering a snapshot older
 * than the latest published version (an item with no adopted version yet is
 * not "behind" — it was never rendered from any snapshot).
 */
export function itemsBehindLatest(
  rows: TemplateItemRow[],
  latestVersion: number,
): TemplateItemRow[] {
  if (latestVersion <= 0) return [];
  return rows.filter((r) => r.templateVersion !== null && r.templateVersion < latestVersion);
}

// ──────────────────────────────────────────────
// Token-id input parsing (Items tab / propagate subset)
// ──────────────────────────────────────────────

/** Mirror of the services adopt/propagate tokenIds cap (template-router.ts). */
export const MAX_TOKEN_IDS = 1000;
const MAX_RANGE_SPAN = MAX_TOKEN_IDS;

export interface TokenIdParse {
  ids: string[];
  errors: string[];
}

/**
 * Parse a free-text token-id list: ids separated by whitespace/commas/
 * semicolons, with inclusive ranges like "100-120". Dedupes (first
 * occurrence wins), caps at MAX_TOKEN_IDS, rejects malformed chunks with
 * per-chunk errors instead of throwing.
 */
export function parseTokenIdInput(text: string): TokenIdParse {
  const ids: string[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  const push = (id: string): boolean => {
    // Normalize "007" → "7" so dedupe and the services BigInt parse agree.
    const normalized = BigInt(id).toString();
    if (seen.has(normalized)) return true;
    if (ids.length >= MAX_TOKEN_IDS) {
      errors.push(`more than ${MAX_TOKEN_IDS} ids — truncated`);
      return false;
    }
    seen.add(normalized);
    ids.push(normalized);
    return true;
  };

  outer: for (const chunk of text.split(/[\s,;]+/)) {
    if (chunk === "") continue;
    if (/^\d+$/.test(chunk)) {
      if (!push(chunk)) break;
      continue;
    }
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(chunk);
    if (range) {
      const start = BigInt(range[1]);
      const end = BigInt(range[2]);
      if (end < start) {
        errors.push(`'${chunk}': range end before start`);
        continue;
      }
      if (end - start + 1n > BigInt(MAX_RANGE_SPAN)) {
        errors.push(`'${chunk}': range spans more than ${MAX_RANGE_SPAN} ids`);
        continue;
      }
      for (let v = start; v <= end; v++) {
        if (!push(v.toString())) break outer;
      }
      continue;
    }
    errors.push(`'${chunk}' is not a token id or range`);
  }

  return { ids, errors };
}

// ──────────────────────────────────────────────
// Snapshot diff (Publish rail) — line diff, no deps
// ──────────────────────────────────────────────

export interface DiffLine {
  type: "same" | "add" | "del";
  /** Line text on the older side ('del'/'same'). */
  left?: string;
  /** Line text on the newer side ('add'/'same'). */
  right?: string;
}

function stableStringify(value: unknown): string {
  const sortKeys = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (typeof v === "object" && v !== null) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) {
        out[k] = sortKeys((v as Record<string, unknown>)[k]);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(sortKeys(value), null, 2);
}

const MAX_DIFF_LINES = 400;

/**
 * Line diff between two JSON values (older → newer), via classic LCS on the
 * pretty-printed, key-sorted lines. Snapshots are small (≤ a few hundred
 * lines by the services field caps); inputs beyond MAX_DIFF_LINES fall back
 * to a plain del-all/add-all listing rather than an O(n²) table.
 */
export function buildJsonDiff(older: unknown, newer: unknown): DiffLine[] {
  const a = stableStringify(older).split("\n");
  const b = stableStringify(newer).split("\n");

  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return [
      ...a.map<DiffLine>((line) => ({ type: "del", left: line })),
      ...b.map<DiffLine>((line) => ({ type: "add", right: line })),
    ];
  }

  // LCS length table.
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: "same", left: a[i], right: b[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "del", left: a[i] });
      i++;
    } else {
      out.push({ type: "add", right: b[j] });
      j++;
    }
  }
  while (i < n) out.push({ type: "del", left: a[i++] });
  while (j < m) out.push({ type: "add", right: b[j++] });
  return out;
}

/** True when the diff contains any non-'same' line. */
export function diffHasChanges(diff: DiffLine[]): boolean {
  return diff.some((l) => l.type !== "same");
}

// ──────────────────────────────────────────────
// Template media convention (Media tab)
// ──────────────────────────────────────────────

/**
 * product_templates has NO media column (services schema) and snapshot media
 * would leak into doc bytes anyway. The Media tab therefore persists uploads
 * as reserved attribute rows — attributes DO flow into rendered docs and fit
 * the services caps (trait_type/value ≤ 200 chars):
 *
 *   { trait_type: "media:hero",    value: "<variant url>" }
 *   { trait_type: "media:gallery", value: "<variant url>" }
 *
 * The Details tab hides media:* rows (they are Media-tab managed); the
 * /catalog table thumb reads the first media:hero.
 */
export const MEDIA_ATTR_PREFIX = "media:";
/** Services freeText cap for attribute values (templates.ts). */
export const ATTR_VALUE_MAX = 200;
/** Services cap on the attributes array (templates.ts). */
export const MAX_ATTRIBUTES = 64;

export interface TemplateMediaRef {
  role: "hero" | "gallery";
  url: string;
}

/**
 * The description as it is sent, or null when there is none.
 *
 * A description is ONE paragraph where it is stored and where a shopper reads
 * it, and tagit-services refuses a line break in it. The field is a text area
 * and people paste several lines, so line breaks and tabs become single spaces
 * here instead of the whole save being refused. (The brand app does the same:
 * apps/business `foldDescription`.)
 */
export function descriptionToSend(text: string): string | null {
  const folded = text
    .replace(/[\t\n\r]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
  return folded === "" ? null : folded;
}

export function isMediaAttribute(attr: TemplateAttribute): boolean {
  return attr.trait_type.startsWith(MEDIA_ATTR_PREFIX);
}

export function mediaListFromAttributes(
  attributes: TemplateAttribute[] | null | undefined,
): TemplateMediaRef[] {
  if (!attributes) return [];
  return attributes
    .filter(isMediaAttribute)
    .map((a) => ({
      role: a.trait_type === "media:hero" ? ("hero" as const) : ("gallery" as const),
      url: a.value,
    }))
    .filter((m) => m.url.length > 0);
}

export type MediaMergeResult =
  | { ok: true; attributes: TemplateAttribute[] }
  | { ok: false; error: string };

/**
 * Replace all media:* attribute rows with `media` (hero first), preserving
 * every non-media attribute in order. Enforces the services caps up front so
 * the user gets instant feedback instead of a 400.
 */
export function mergeMediaIntoAttributes(
  attributes: TemplateAttribute[] | null | undefined,
  media: TemplateMediaRef[],
): MediaMergeResult {
  for (const m of media) {
    if (m.url.length === 0 || m.url.length > ATTR_VALUE_MAX) {
      return { ok: false, error: `media url must be 1–${ATTR_VALUE_MAX} chars` };
    }
  }
  const kept = (attributes ?? []).filter((a) => !isMediaAttribute(a));
  const heroFirst = [...media].sort((a, b) => (a.role === b.role ? 0 : a.role === "hero" ? -1 : 1));
  const next = [
    ...kept,
    ...heroFirst.map((m) => ({ trait_type: `${MEDIA_ATTR_PREFIX}${m.role}`, value: m.url })),
  ];
  if (next.length > MAX_ATTRIBUTES) {
    return { ok: false, error: `attributes cap is ${MAX_ATTRIBUTES} rows (services limit)` };
  }
  return { ok: true, attributes: next };
}

/** Thumb for the /catalog table: first media:hero, else first media:*. */
export function templateThumbUrl(
  attributes: TemplateAttribute[] | null | undefined,
): string | null {
  const media = mediaListFromAttributes(attributes);
  return media.find((m) => m.role === "hero")?.url ?? media[0]?.url ?? null;
}
