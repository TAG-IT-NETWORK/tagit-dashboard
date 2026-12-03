/**
 * Brand records as the console reads them (TAP-T16). PURE: parsing and the
 * words of the Brands page, so both are unit-testable without a browser.
 */

export interface Brand {
  id: string;
  name: string;
  logoUrl: string | null;
  treasuryWallet: string | null;
  defaultMintRecipient: string | null;
  /**
   * Card payments (test mode) for the items this brand itself has on sale.
   * True only when tagit-services says exactly `true`.
   */
  cardCheckout: boolean;
  /**
   * After-sale links (RESET-13, RESET-20): the web domains this brand's links
   * may be on, and where a tap page sends its customers for a return, for
   * warranty, for a repair, and to its own store. Staff only.
   */
  linkDomains: string[];
  returnUrl: string | null;
  warrantyUrl: string | null;
  repairUrl: string | null;
  storeUrl: string | null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** tagit-services' brand list, or [] for anything that is not one. Rows without an id or name are dropped. */
export function parseBrands(value: unknown): Brand[] {
  if (!Array.isArray(value)) return [];
  const out: Brand[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) continue;
    const row = raw as Record<string, unknown>;
    const id = text(row.id);
    const name = text(row.name);
    if (!id || !name) continue;
    out.push({
      id,
      name,
      logoUrl: text(row.logoUrl),
      treasuryWallet: text(row.treasuryWallet),
      defaultMintRecipient: text(row.defaultMintRecipient),
      cardCheckout: row.cardCheckout === true,
      linkDomains: Array.isArray(row.linkDomains)
        ? row.linkDomains.filter((d): d is string => typeof d === "string" && d.length > 0)
        : [],
      returnUrl: text(row.returnUrl),
      warrantyUrl: text(row.warrantyUrl),
      repairUrl: text(row.repairUrl),
      storeUrl: text(row.storeUrl),
    });
  }
  return out;
}

// ── After-sale links ─────────────────────────────────────────────────────────

/** The four links, in the order the tap page shows them, with the words staff see. */
export const BRAND_LINKS = [
  { field: "returnUrl", label: "Start a return" },
  { field: "warrantyUrl", label: "Check warranty" },
  { field: "repairUrl", label: "Book a repair" },
  { field: "storeUrl", label: "Shop again (the brand's store)" },
] as const;
export type BrandLinkField = (typeof BRAND_LINKS)[number]["field"];

export const MAX_LINK_DOMAINS = 10;
const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** What staff typed as the domain list: names split on commas, spaces or new lines, lower case, once each. */
export function parseDomainList(typed: string): string[] {
  const seen = new Set<string>();
  for (const part of typed.split(/[\s,]+/)) {
    const domain = part.trim().toLowerCase();
    if (domain) seen.add(domain);
  }
  return [...seen].sort();
}

/** Why a domain list cannot be saved, in plain words, or null. tagit-services checks again. */
export function domainListProblem(domains: readonly string[]): string | null {
  if (domains.length > MAX_LINK_DOMAINS) return `At most ${MAX_LINK_DOMAINS} domains.`;
  const bad = domains.find((domain) => !DOMAIN.test(domain));
  return bad === undefined
    ? null
    : `"${bad}" is not a plain domain name. Write it like example.com: no https://, no path, no port.`;
}

/**
 * Why one link cannot be saved, in plain words, or null. Empty is fine: it
 * clears the link. The same rule tagit-services applies, said for a person:
 * https, no user name, password or port, and on one of the brand's domains.
 */
export function linkProblem(typed: string, domains: readonly string[]): string | null {
  const value = typed.trim();
  if (value === "") return null;
  if (!value.startsWith("https://")) return "Must start with https://";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "This is not a full web address.";
  }
  if (url.username !== "" || url.password !== "") return "Must not carry a user name or password.";
  if (url.port !== "") return "Must not name a port.";
  if (url.hash !== "") return "Must not end in a # part.";
  const host = url.hostname.toLowerCase();
  if (!domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) {
    return domains.length === 0
      ? "Add the brand's domain to the list first."
      : "Must be on one of the brand's domains listed above.";
  }
  return null;
}

// ── Card payments per brand ──────────────────────────────────────────────────

export interface CardSwitch {
  /** What the card says right now. */
  state: string;
  /** The button. */
  action: string;
  /** What pressing the button will do: true = switch on. */
  turnOn: boolean;
  /** Why the button cannot be pressed, or null when it can. */
  blocked: string | null;
  /** What the confirm box asks. */
  confirm: string;
  /** What the page says after it worked. */
  done: string;
}

/**
 * The words of the card-payments switch on a brand's card (staff only).
 *
 * Switching ON needs the wallet that receives the brand's new items: card is
 * offered only for an item that wallet still holds and has on sale, so with
 * no wallet on record the switch could never open anything. Switching OFF is
 * never held back.
 */
export function cardSwitch(brand: Brand): CardSwitch {
  if (brand.cardCheckout) {
    return {
      state: "On. Items this brand has on sale offer Card and the crypto wallet.",
      action: "Turn card payments off",
      turnOn: false,
      blocked: null,
      confirm: `Turn card payments off for ${brand.name}? Its items on sale will offer the crypto wallet only. A payment that was already made is still completed.`,
      done: `Card payments are now off for ${brand.name}.`,
    };
  }
  return {
    state: "Off. Items this brand has on sale offer the crypto wallet only.",
    action: "Turn card payments on",
    turnOn: true,
    blocked:
      brand.defaultMintRecipient === null
        ? "Save the wallet that receives the brand's new items first. Card is offered only for items that wallet has on sale."
        : null,
    confirm: `Turn card payments on for ${brand.name}? Every item the brand itself has on sale will offer Card. Test mode: only test cards work and no real money moves.`,
    done: `Card payments are now on for ${brand.name}.`,
  };
}

export interface UnassignedTemplate {
  id: string;
  name: string;
  sku: string | null;
  status: string;
}

/** The templates of a services list that belong to NO brand, reduced to what the picker shows. */
export function unassignedTemplates(value: unknown): UnassignedTemplate[] {
  if (!Array.isArray(value)) return [];
  const out: UnassignedTemplate[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) continue;
    const row = raw as Record<string, unknown>;
    const id = text(row.id);
    // Only an explicit "no brand". A row whose brand is missing from the
    // answer is not offered: it may well have one.
    if (!id || row.businessId !== null) continue;
    out.push({
      id,
      name: text(row.name) ?? id,
      sku: text(row.sku),
      status: text(row.status) ?? "draft",
    });
  }
  return out;
}

/** A new brand's id, as tagit-services takes it. Mirrors NEW_BUSINESS_ID there. */
const NEW_BRAND_ID = /^[a-z0-9][a-z0-9-]{1,62}$/;

/** "Aurora Skin Co." → "aurora-skin-co": a starting point the admin can edit. */
export function suggestBrandId(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

export function isValidBrandId(id: string): boolean {
  return NEW_BRAND_ID.test(id);
}

const WALLET = /^0x[0-9a-fA-F]{40}$/;

/** "" is "none"; anything else must look like a wallet. The server checks the rest. */
export function isWalletOrEmpty(value: string): boolean {
  return value === "" || WALLET.test(value);
}

/** What a failed brand request says, by tagit-services' short code. Never the code itself alone. */
export function brandError(code: unknown, status: number): string {
  switch (code) {
    case "BUSINESS_EXISTS":
      return "A brand with that ID already exists. Choose another ID.";
    case "UNKNOWN_BUSINESS":
    case "NOT_FOUND":
      return "That brand no longer exists. Refresh the page.";
    case "PLATFORM_ONLY":
    case "FORBIDDEN":
      return "Only a platform admin can manage brands.";
    case "VALIDATION_ERROR":
    case "INVALID_REQUEST":
      return "Some details were not accepted. Check the ID, the logo address, the wallet addresses and the links.";
    case "UNAUTHENTICATED":
      return "Your session ended. Sign in again.";
    default:
      // 0: the request never left, or never came back.
      return status === 0
        ? "Could not reach the brand service. Check your connection and try again."
        : `Could not reach the brand service (${status}). Try again.`;
  }
}

export interface AssignOutcome {
  templates: { assigned: string[]; skipped: Array<{ id: string; reason: string }> };
  items: { assigned: string[]; skipped: Array<{ id: string; reason: string }> };
  listings: number;
}

function list(value: unknown): {
  assigned: string[];
  skipped: Array<{ id: string; reason: string }>;
} {
  const v = (value ?? {}) as { assigned?: unknown; skipped?: unknown };
  const assigned = Array.isArray(v.assigned)
    ? v.assigned.filter((x): x is string => typeof x === "string")
    : [];
  const skipped = Array.isArray(v.skipped)
    ? v.skipped.flatMap((x) => {
        const r = (x ?? {}) as { id?: unknown; reason?: unknown };
        return typeof r.id === "string" && typeof r.reason === "string"
          ? [{ id: r.id, reason: r.reason }]
          : [];
      })
    : [];
  return { assigned, skipped };
}

export function parseAssignOutcome(body: unknown): AssignOutcome | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.ok !== true) return null;
  return {
    templates: list(b.templates),
    items: list(b.items),
    listings: typeof b.listings === "number" ? b.listings : 0,
  };
}

const SKIP_WORDS: Record<string, string> = {
  has_brand: "already belongs to a brand",
  not_found: "was not found",
  has_template: "belongs to a product; give the product instead",
};

/** One plain sentence about what an assign did, and one line per thing it left alone. */
export function describeAssign(outcome: AssignOutcome, brandName: string): string[] {
  const moved = outcome.templates.assigned.length;
  const lines: string[] = [];
  if (moved > 0) {
    lines.push(
      `${moved} product${moved === 1 ? "" : "s"} now belong${moved === 1 ? "s" : ""} to ${brandName}, with every item made from ${moved === 1 ? "it" : "them"}.`,
    );
  }
  if (outcome.items.assigned.length > 0) {
    const n = outcome.items.assigned.length;
    lines.push(
      `${n} single item${n === 1 ? "" : "s"} now belong${n === 1 ? "s" : ""} to ${brandName}.`,
    );
  }
  if (lines.length === 0) lines.push("Nothing was moved.");
  for (const skipped of [...outcome.templates.skipped, ...outcome.items.skipped]) {
    lines.push(`${skipped.id} ${SKIP_WORDS[skipped.reason] ?? "was left as it is"}.`);
  }
  return lines;
}

// ── Logo upload (TAP-T17) ────────────────────────────────────────────────────

/** What the media pipeline accepts. It refuses SVG and HEIC by their contents. */
export const LOGO_FILE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

/**
 * Vercel refuses request bodies over about 4.5 MB before our proxy runs, so
 * check the size first and say so in words.
 */
export const LOGO_MAX_BYTES = 4.5 * 1024 * 1024;

/** Why this file cannot be uploaded as a logo, or null when it can. */
export function logoFileProblem(file: { type: string; size: number }): string | null {
  if (!(LOGO_FILE_TYPES as readonly string[]).includes(file.type)) {
    return "Use a PNG, JPG or WebP image. A PNG with a clear background works best.";
  }
  if (file.size > LOGO_MAX_BYTES) {
    return "That image is over 4.5 MB. Export a smaller copy and try again.";
  }
  if (file.size === 0) return "That file is empty.";
  return null;
}

/**
 * True for an address the logo preview may load: plain https, no sign-in
 * details in it. The brand app applies the same rule before it shows a logo.
 */
export function isShowableLogo(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 500) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

/**
 * The logo address out of the media pipeline's answer
 * ({ ok, media: [{ urls: { orig, lg, md, sm, t } }] }).
 *
 * The small copy (400 px wide, shape kept) is the one to use: a logo is shown
 * at 32 px, and the square thumbnail `t` would cut a wide logo's sides off.
 * Null when the answer has no usable https address.
 */
export function logoUrlFromUpload(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const record = data as { ok?: unknown; media?: unknown };
  if (record.ok !== true || !Array.isArray(record.media)) return null;
  const first = record.media[0] as { urls?: Record<string, unknown> } | undefined;
  const urls = first?.urls;
  if (typeof urls !== "object" || urls === null) return null;
  for (const size of ["sm", "md", "lg", "orig"] as const) {
    if (isShowableLogo(urls[size])) return urls[size];
  }
  return null;
}
