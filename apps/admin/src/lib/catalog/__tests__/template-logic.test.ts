import { describe, expect, it } from "vitest";

import {
  MAX_TOKEN_IDS,
  buildJsonDiff,
  canMutateCatalog,
  canPublishCatalog,
  computePublishState,
  deepJsonEqual,
  descriptionToSend,
  diffHasChanges,
  formatMsrpDisplay,
  formatUsdc6Display,
  itemsBehindLatest,
  listTemplateParts,
  mediaListFromAttributes,
  mergeMediaIntoAttributes,
  mintReadiness,
  parseTokenIdInput,
  readTemplateItemRow,
  readTemplateItemsPage,
  TEMPLATE_PARTS,
  TEMPLATE_PART_LABELS,
  TEMPLATE_PART_TAB,
  templateGaps,
  templateStatusStyle,
  templateThumbUrl,
  usdc6ToDecimalInput,
  workingCopySnapshot,
  type TemplatePart,
} from "@/lib/catalog/template-logic";
import type { TemplateDto, TemplateVersionDto } from "@/lib/catalog/template-types";

function makeTemplate(overrides: Partial<TemplateDto> = {}): TemplateDto {
  return {
    id: "tpl_01ABC",
    slug: "pdrn-cream-01abc",
    status: "draft",
    version: 0,
    name: "PDRN Capsule Cream",
    brand: "TAG IT",
    model: "PDRN-100",
    sku: "CW2288-111",
    category: "cosmetics",
    origin: "Seoul",
    description: "A cream",
    attributes: [{ trait_type: "Volume", value: "100ml" }],
    priceUsdc6: "22500000",
    msrpAmount: 2500,
    msrpCurrency: "USD",
    businessId: null,
    createdBy: "tester",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

function versionOf(t: TemplateDto, version: number): TemplateVersionDto {
  return {
    version,
    snapshot: workingCopySnapshot(t),
    publishedBy: "tester",
    publishedAt: "2026-08-02T00:00:00.000Z",
  };
}

describe("canMutateCatalog", () => {
  it("allows editors and admins, blocks viewers", () => {
    expect(canMutateCatalog("viewer")).toBe(false);
    expect(canMutateCatalog("editor")).toBe(true);
    expect(canMutateCatalog("admin")).toBe(true);
  });

  it("post-T32: null role (unauthenticated / not enrolled) fails closed", () => {
    expect(canMutateCatalog(null)).toBe(false);
  });
});

describe("canPublishCatalog", () => {
  it("admin only", () => {
    expect(canPublishCatalog("admin")).toBe(true);
    expect(canPublishCatalog("editor")).toBe(false);
    expect(canPublishCatalog("viewer")).toBe(false);
    expect(canPublishCatalog(null)).toBe(false);
  });
});

describe("templateStatusStyle", () => {
  it("maps the three services statuses", () => {
    expect(templateStatusStyle("draft").label).toBe("Draft");
    expect(templateStatusStyle("published").label).toBe("Published");
    expect(templateStatusStyle("archived").label).toBe("Archived");
  });

  it("passes unknown statuses through as their own label", () => {
    expect(templateStatusStyle("weird").label).toBe("weird");
  });
});

describe("formatUsdc6Display", () => {
  it("formats minor units with half-up cent rounding (mirror of services)", () => {
    expect(formatUsdc6Display("22500000")).toBe("$22.50");
    expect(formatUsdc6Display("0")).toBe("$0.00");
    expect(formatUsdc6Display("1")).toBe("$0.00"); // 0.000001 → rounds down
    expect(formatUsdc6Display("5000")).toBe("$0.01"); // half rounds up
    expect(formatUsdc6Display("4999")).toBe("$0.00");
    expect(formatUsdc6Display("19990000")).toBe("$19.99");
  });

  it("rejects null and malformed strings", () => {
    expect(formatUsdc6Display(null)).toBeNull();
    expect(formatUsdc6Display(undefined)).toBeNull();
    expect(formatUsdc6Display("12.5")).toBeNull();
    expect(formatUsdc6Display("-1")).toBeNull();
    expect(formatUsdc6Display("")).toBeNull();
  });
});

describe("usdc6ToDecimalInput", () => {
  it("round-trips minor units to the input decimal format", () => {
    expect(usdc6ToDecimalInput("22500000")).toBe("22.5");
    expect(usdc6ToDecimalInput("22000000")).toBe("22");
    expect(usdc6ToDecimalInput("1")).toBe("0.000001");
    expect(usdc6ToDecimalInput("0")).toBe("0");
  });

  it("returns empty string for null/malformed", () => {
    expect(usdc6ToDecimalInput(null)).toBe("");
    expect(usdc6ToDecimalInput("x")).toBe("");
  });
});

describe("formatMsrpDisplay", () => {
  it("uses the per-currency exponent", () => {
    expect(formatMsrpDisplay(2500, "USD")).toBe("25.00 USD");
    expect(formatMsrpDisplay(2500, "JPY")).toBe("2500 JPY");
    expect(formatMsrpDisplay(2500, "KWD")).toBe("2.500 KWD");
  });

  it("returns null for unset or unsupported values", () => {
    expect(formatMsrpDisplay(null, "USD")).toBeNull();
    expect(formatMsrpDisplay(2500, null)).toBeNull();
    expect(formatMsrpDisplay(2500, "XXX")).toBeNull();
    expect(formatMsrpDisplay(-1, "USD")).toBeNull();
    expect(formatMsrpDisplay(2.5, "USD")).toBeNull();
  });
});

describe("deepJsonEqual", () => {
  it("compares nested structures by value", () => {
    expect(deepJsonEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(deepJsonEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(deepJsonEqual([1, 2], [2, 1])).toBe(false);
    expect(deepJsonEqual(null, null)).toBe(true);
    expect(deepJsonEqual({ a: undefined }, {})).toBe(false); // key presence matters
  });
});

describe("computePublishState", () => {
  it("never published → version 0, no drift signals", () => {
    const t = makeTemplate();
    expect(computePublishState(t, [])).toEqual({
      latestVersion: 0,
      workingDirty: false,
      itemsDrift: "none",
    });
  });

  it("clean working copy on v1 → info-level items note, not dirty", () => {
    const t = makeTemplate({ status: "published", version: 1 });
    const state = computePublishState(t, [versionOf(t, 1)]);
    expect(state.latestVersion).toBe(1);
    expect(state.workingDirty).toBe(false);
    expect(state.itemsDrift).toBe("info");
  });

  it("edited working copy after publish → workingDirty (fork drift)", () => {
    const published = makeTemplate({ status: "published", version: 1 });
    const edited = { ...published, name: "PDRN Capsule Cream v2" };
    const state = computePublishState(edited, [versionOf(published, 1)]);
    expect(state.workingDirty).toBe(true);
  });

  it("republish (v2) → items flagged behind until propagate", () => {
    const t = makeTemplate({ status: "published", version: 2 });
    const state = computePublishState(t, [versionOf(t, 1), versionOf(t, 2)]);
    expect(state.latestVersion).toBe(2);
    expect(state.itemsDrift).toBe("behind");
  });

  it("uses the HIGHEST version even when the list is descending (services order)", () => {
    const t = makeTemplate({ status: "published", version: 3 });
    const versions = [versionOf(t, 3), versionOf(t, 2), versionOf(t, 1)];
    expect(computePublishState(t, versions).latestVersion).toBe(3);
  });
});

describe("workingCopySnapshot product facts (TAP-T09)", () => {
  const FACTS = { size: "50 ml", ingredients: "Aqua, Glycerin", useWithinMonths: 12 };
  const SNAPSHOT_KEYS = [
    "name",
    "brand",
    "model",
    "sku",
    "category",
    "origin",
    "description",
    "attributes",
    "priceUsdc6",
    "msrpAmount",
    "msrpCurrency",
    "slug",
  ];

  it("keeps the twelve-key shape for a template without facts", () => {
    // Absent (an API older than facts), null (unset) and undefined all mean none.
    for (const t of [
      makeTemplate(),
      makeTemplate({ facts: null }),
      makeTemplate({ facts: undefined }),
    ]) {
      expect(Object.keys(workingCopySnapshot(t))).toEqual(SNAPSHOT_KEYS);
    }
  });

  it("does not report unpublished changes against a snapshot published before facts existed", () => {
    const published = makeTemplate({ status: "published", version: 1 });
    const oldSnapshot = versionOf(published, 1);
    expect(oldSnapshot.snapshot).not.toHaveProperty("facts");
    // The same template read from an API that now returns facts: null.
    const reread = makeTemplate({ status: "published", version: 1, facts: null });
    expect(computePublishState(reread, [oldSnapshot]).workingDirty).toBe(false);
  });

  it("carries the facts when there are some, the way services snapshots them", () => {
    const snapshot = workingCopySnapshot(makeTemplate({ facts: FACTS }));
    expect(snapshot.facts).toEqual(FACTS);
    expect(Object.keys(snapshot)).toEqual([...SNAPSHOT_KEYS, "facts"]);
  });

  it("reports unpublished changes when the facts were added, edited or cleared", () => {
    const withFacts = makeTemplate({ status: "published", version: 1, facts: FACTS });
    const published = [versionOf(withFacts, 1)];
    expect(computePublishState(withFacts, published).workingDirty).toBe(false);

    const edited = makeTemplate({ ...withFacts, facts: { ...FACTS, size: "30 ml" } });
    expect(computePublishState(edited, published).workingDirty).toBe(true);
    const cleared = makeTemplate({ ...withFacts, facts: null });
    expect(computePublishState(cleared, published).workingDirty).toBe(true);

    const plain = makeTemplate({ status: "published", version: 1, facts: null });
    const added = makeTemplate({ ...plain, facts: FACTS });
    expect(computePublishState(added, [versionOf(plain, 1)]).workingDirty).toBe(true);
  });
});

describe("parseTokenIdInput", () => {
  it("parses ids separated by commas, whitespace and semicolons", () => {
    expect(parseTokenIdInput("1, 2\n3;4\t5").ids).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("expands inclusive ranges", () => {
    const { ids, errors } = parseTokenIdInput("10-13");
    expect(ids).toEqual(["10", "11", "12", "13"]);
    expect(errors).toEqual([]);
  });

  it("dedupes and normalizes leading zeros", () => {
    const { ids } = parseTokenIdInput("007 7 8 008");
    expect(ids).toEqual(["7", "8"]);
  });

  it("reports malformed chunks and inverted ranges without throwing", () => {
    const { ids, errors } = parseTokenIdInput("5 abc 9-7 0x12");
    expect(ids).toEqual(["5"]);
    expect(errors).toHaveLength(3);
  });

  it("caps the total at the services MAX_TOKEN_IDS", () => {
    const { ids, errors } = parseTokenIdInput(`1-${MAX_TOKEN_IDS + 5}`);
    expect(ids).toHaveLength(0);
    expect(errors.some((e) => e.includes("range spans"))).toBe(true);
    const flat = parseTokenIdInput(
      Array.from({ length: MAX_TOKEN_IDS + 3 }, (_, i) => String(i + 1)).join(" "),
    );
    expect(flat.ids).toHaveLength(MAX_TOKEN_IDS);
    expect(flat.errors.some((e) => e.includes("truncated"))).toBe(true);
  });

  it("handles empty input", () => {
    expect(parseTokenIdInput("  \n ")).toEqual({ ids: [], errors: [] });
  });
});

describe("buildJsonDiff", () => {
  it("identical values → all-same lines", () => {
    const diff = buildJsonDiff({ a: 1 }, { a: 1 });
    expect(diffHasChanges(diff)).toBe(false);
    expect(diff.every((l) => l.type === "same")).toBe(true);
  });

  it("changed scalar → paired del/add lines with context preserved", () => {
    const diff = buildJsonDiff({ name: "old", sku: "S1" }, { name: "new", sku: "S1" });
    expect(diffHasChanges(diff)).toBe(true);
    const dels = diff.filter((l) => l.type === "del").map((l) => l.left);
    const adds = diff.filter((l) => l.type === "add").map((l) => l.right);
    expect(dels).toEqual(['  "name": "old",']);
    expect(adds).toEqual(['  "name": "new",']);
    expect(diff.filter((l) => l.type === "same").length).toBeGreaterThan(0);
  });

  it("added key shows as add-only", () => {
    const diff = buildJsonDiff({ a: 1 }, { a: 1, b: 2 });
    expect(diff.filter((l) => l.type === "del")).toHaveLength(1); // '"a": 1' loses its comma
    expect(diff.filter((l) => l.type === "add")).toHaveLength(2);
  });

  it("key order does not create phantom diffs (stable stringify)", () => {
    const diff = buildJsonDiff({ a: 1, b: 2 }, { b: 2, a: 1 });
    expect(diffHasChanges(diff)).toBe(false);
  });
});

describe("template media attributes", () => {
  it("round-trips media through attribute rows, hero first", () => {
    const merged = mergeMediaIntoAttributes(
      [{ trait_type: "Volume", value: "100ml" }],
      [
        { role: "gallery", url: "https://media.tagit.network/i/bb/lg.webp" },
        { role: "hero", url: "https://media.tagit.network/i/aa/lg.webp" },
      ],
    );
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.attributes).toEqual([
      { trait_type: "Volume", value: "100ml" },
      { trait_type: "media:hero", value: "https://media.tagit.network/i/aa/lg.webp" },
      { trait_type: "media:gallery", value: "https://media.tagit.network/i/bb/lg.webp" },
    ]);
    expect(mediaListFromAttributes(merged.attributes)).toEqual([
      { role: "hero", url: "https://media.tagit.network/i/aa/lg.webp" },
      { role: "gallery", url: "https://media.tagit.network/i/bb/lg.webp" },
    ]);
  });

  it("replaces existing media rows instead of appending duplicates", () => {
    const merged = mergeMediaIntoAttributes(
      [
        { trait_type: "media:hero", value: "https://old.example/x.webp" },
        { trait_type: "Volume", value: "100ml" },
      ],
      [{ role: "hero", url: "https://media.tagit.network/i/cc/lg.webp" }],
    );
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.attributes.filter((a) => a.trait_type === "media:hero")).toHaveLength(1);
    expect(merged.attributes[0]).toEqual({ trait_type: "Volume", value: "100ml" });
  });

  it("enforces the services value-length and row-count caps", () => {
    const tooLong = mergeMediaIntoAttributes([], [{ role: "hero", url: "x".repeat(201) }]);
    expect(tooLong.ok).toBe(false);
    const full = Array.from({ length: 64 }, (_, i) => ({
      trait_type: `k${i}`,
      value: "v",
    }));
    const overflow = mergeMediaIntoAttributes(full, [
      { role: "hero", url: "https://media.tagit.network/i/dd/lg.webp" },
    ]);
    expect(overflow.ok).toBe(false);
  });

  it("templateThumbUrl prefers the hero", () => {
    expect(
      templateThumbUrl([
        { trait_type: "media:gallery", value: "https://g.example/1.webp" },
        { trait_type: "media:hero", value: "https://h.example/1.webp" },
      ]),
    ).toBe("https://h.example/1.webp");
    expect(
      templateThumbUrl([{ trait_type: "media:gallery", value: "https://g.example/1.webp" }]),
    ).toBe("https://g.example/1.webp");
    expect(templateThumbUrl([{ trait_type: "Volume", value: "100ml" }])).toBeNull();
    expect(templateThumbUrl(null)).toBeNull();
  });
});

// ──────────────────────────────────────────────
// Template-items enumeration page (WB-05)
// ──────────────────────────────────────────────

/** Services admin-list.ts CatalogListItem, JSON-serialized. */
function makeItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tokenId: "42",
    name: "PDRN Capsule Cream",
    templateId: "tpl_01ABC",
    templateVersion: 2,
    serial: "SN-0042",
    lifecycle: "anchored",
    bound: true,
    visibility: "public",
    saleState: "not_for_sale",
    priceUsdc6: null,
    priceDisplay: null,
    anchorStatus: "confirmed",
    latestVersion: 2,
    anchoredVersion: 2,
    heroMediaSha: null,
    drift: false,
    needsProductInfo: false,
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("readTemplateItemRow (WB-05)", () => {
  it("maps a full enumeration item", () => {
    expect(readTemplateItemRow(makeItem())).toEqual({
      tokenId: "42",
      name: "PDRN Capsule Cream",
      serial: "SN-0042",
      lifecycle: "anchored",
      templateVersion: 2,
      bound: true,
      restricted: false,
      anchoredVersion: 2,
      latestVersion: 2,
      anchorStatus: "confirmed",
      drift: false,
      needsProductInfo: false,
    });
  });

  it("marks restricted visibility and needs-product-info", () => {
    const row = readTemplateItemRow(
      makeItem({ visibility: "restricted", name: null, needsProductInfo: true }),
    );
    expect(row).toMatchObject({ restricted: true, name: null, needsProductInfo: true });
  });

  it("drops malformed entries (bad/missing tokenId, non-objects)", () => {
    expect(readTemplateItemRow(null)).toBeNull();
    expect(readTemplateItemRow("x")).toBeNull();
    expect(readTemplateItemRow(makeItem({ tokenId: "abc" }))).toBeNull();
    expect(readTemplateItemRow(makeItem({ tokenId: undefined }))).toBeNull();
  });
});

describe("readTemplateItemsPage (WB-05)", () => {
  it("parses an {ok, items, nextCursor} envelope", () => {
    const page = readTemplateItemsPage({
      ok: true,
      templateId: "tpl_01ABC",
      count: 2,
      items: [makeItem(), makeItem({ tokenId: "43" }), { junk: true }],
      nextCursor: "43",
    });
    expect(page).not.toBeNull();
    expect(page!.rows.map((r) => r.tokenId)).toEqual(["42", "43"]);
    expect(page!.nextCursor).toBe("43");
  });

  it("normalizes a missing/last-page cursor to null", () => {
    expect(readTemplateItemsPage({ ok: true, items: [] })!.nextCursor).toBeNull();
    expect(readTemplateItemsPage({ ok: true, items: [], nextCursor: null })!.nextCursor).toBeNull();
  });

  it("returns null for error envelopes and garbage", () => {
    expect(readTemplateItemsPage(null)).toBeNull();
    expect(readTemplateItemsPage({ ok: false, error: "boom" })).toBeNull();
    expect(readTemplateItemsPage({ ok: true, items: "nope" })).toBeNull();
  });
});

describe("itemsBehindLatest (WB-05 drift banner from enumerated rows)", () => {
  const rows = [
    readTemplateItemRow(makeItem({ tokenId: "1", templateVersion: 1 }))!,
    readTemplateItemRow(makeItem({ tokenId: "2", templateVersion: 2 }))!,
    readTemplateItemRow(makeItem({ tokenId: "3", templateVersion: null }))!,
  ];

  it("returns exactly the rows rendering an older snapshot", () => {
    expect(itemsBehindLatest(rows, 2).map((r) => r.tokenId)).toEqual(["1"]);
  });

  it("never-adopted rows (templateVersion null) are not behind", () => {
    expect(itemsBehindLatest(rows, 2).some((r) => r.tokenId === "3")).toBe(false);
  });

  it("empty when nothing is published yet", () => {
    expect(itemsBehindLatest(rows, 0)).toEqual([]);
  });
});

// ── What a template needs before publishing and minting (TAP-T19) ────────────

const SHA = "5".repeat(64);
const PHOTO = `https://media.tagit.network/i/${SHA}/lg.webp`;
const photoRow = (value: string, trait = "media:hero") => ({ trait_type: trait, value });

/** A template with every part: makeTemplate() has all the text and no photo. */
function completeTemplate(overrides: Partial<TemplateDto> = {}): TemplateDto {
  return makeTemplate({ attributes: [photoRow(PHOTO)], ...overrides });
}

describe("templateGaps", () => {
  const TEXT_PARTS = [
    "name",
    "brand",
    "model",
    "sku",
    "category",
    "origin",
    "description",
  ] as const;

  it("finds nothing missing on a complete template", () => {
    expect(templateGaps(completeTemplate())).toEqual([]);
  });

  it.each(TEXT_PARTS)("names %s, and only it, when it is empty, blank or not there", (part) => {
    for (const value of [null, "", "   "]) {
      expect(
        templateGaps(completeTemplate({ [part]: value } as Partial<TemplateDto>)),
        JSON.stringify(value),
      ).toEqual([part]);
    }
  });

  it("names the photo when there is none", () => {
    expect(templateGaps(makeTemplate())).toEqual(["photo"]); // only an ordinary attribute row
    expect(templateGaps(completeTemplate({ attributes: null }))).toEqual(["photo"]);
    expect(templateGaps(completeTemplate({ attributes: [] }))).toEqual(["photo"]);
  });

  it("takes a hero or a gallery photo from our own media pipeline, and nothing else", () => {
    expect(
      templateGaps(completeTemplate({ attributes: [photoRow(PHOTO, "media:gallery")] })),
    ).toEqual([]);
    const notPhotos = [
      photoRow(`https://evil.example/i/${SHA}/lg.webp`),
      photoRow(`http://media.tagit.network/i/${SHA}/lg.webp`),
      photoRow(`https://media.tagit.network.evil.example/i/${SHA}/lg.webp`),
      photoRow(`https://media.tagit.network/i/${"5".repeat(63)}/lg.webp`),
      photoRow(`https://media.tagit.network/i/${SHA}/lg.png`),
      photoRow("https://media.tagit.network/photo.webp"),
      photoRow(""),
      photoRow(PHOTO, "media:video"),
      photoRow(PHOTO, "Color"),
    ];
    for (const row of notPhotos) {
      expect(templateGaps(completeTemplate({ attributes: [row] })), JSON.stringify(row)).toEqual([
        "photo",
      ]);
    }
  });

  it("lists several gaps in one fixed order", () => {
    expect(
      templateGaps(
        completeTemplate({ description: null, attributes: null, brand: " ", sku: null }),
      ),
    ).toEqual(["brand", "sku", "description", "photo"]);
    expect([...TEMPLATE_PARTS]).toEqual([
      "name",
      "brand",
      "model",
      "sku",
      "category",
      "origin",
      "description",
      "photo",
    ]);
  });

  it("judges a published snapshot the same way as a working copy", () => {
    const complete = completeTemplate();
    expect(templateGaps(workingCopySnapshot(complete))).toEqual([]);
    expect(templateGaps(workingCopySnapshot(completeTemplate({ model: null })))).toEqual(["model"]);
    // Odd shapes do not throw.
    expect(templateGaps({})).toEqual([...TEMPLATE_PARTS]);
    expect(templateGaps({ name: 7, attributes: "nope" })).toEqual([...TEMPLATE_PARTS]);
  });

  it("every part has a label and a tab where it is filled in", () => {
    for (const part of TEMPLATE_PARTS) {
      expect(TEMPLATE_PART_LABELS[part], part).toMatch(/^[A-Z]/);
      expect(["Details", "Media"], part).toContain(TEMPLATE_PART_TAB[part]);
    }
    expect(TEMPLATE_PART_TAB.photo).toBe("Media");
    expect(TEMPLATE_PART_LABELS.sku).toBe("SKU");
    expect(TEMPLATE_PART_LABELS.origin).toBe("Origin");
  });
});

describe("listTemplateParts", () => {
  it("reads as part of a sentence", () => {
    expect(listTemplateParts(["brand"])).toBe("Brand");
    expect(listTemplateParts(["photo"])).toBe("A photo");
    expect(listTemplateParts(["brand", "photo"])).toBe("Brand and a photo");
    expect(listTemplateParts(["brand", "sku", "origin", "photo"] as TemplatePart[])).toBe(
      "Brand, SKU, Origin and a photo",
    );
    expect(listTemplateParts([])).toBe("");
  });
});

describe("mintReadiness", () => {
  it("a template with no published version is not ready", () => {
    expect(mintReadiness([])).toEqual({ published: false, missing: [] });
  });

  it("judges the LATEST published version, whatever order they arrive in", () => {
    const complete = completeTemplate();
    const noPhoto = completeTemplate({ attributes: null });
    // v1 incomplete, v2 complete → ready.
    expect(mintReadiness([versionOf(noPhoto, 1), versionOf(complete, 2)])).toEqual({
      published: true,
      missing: [],
    });
    expect(mintReadiness([versionOf(complete, 2), versionOf(noPhoto, 1)])).toEqual({
      published: true,
      missing: [],
    });
    // v1 complete, v2 incomplete → not ready, and it says why.
    expect(mintReadiness([versionOf(complete, 1), versionOf(noPhoto, 2)])).toEqual({
      published: true,
      missing: ["photo"],
    });
  });

  it("does not look at the working copy at all", () => {
    // Only versions go in: an editor fix that was not published changes nothing.
    const published = completeTemplate({ brand: null });
    expect(mintReadiness([versionOf(published, 1)])).toEqual({
      published: true,
      missing: ["brand"],
    });
  });
});

describe("descriptionToSend", () => {
  it("sends several pasted lines as one paragraph, which tagit-services accepts", () => {
    expect(descriptionToSend("Full-grain leather.\n\nLined in cotton.\r\nMade to last.")).toBe(
      "Full-grain leather. Lined in cotton. Made to last.",
    );
    expect(descriptionToSend("A\tB  \n  C")).toBe("A B C");
    // Nothing tagit-services refuses is left: no character below a space.
    const sent = descriptionToSend("one\ntwo\rthree\tfour") ?? "";
    expect([...sent].every((c) => c.charCodeAt(0) >= 0x20)).toBe(true);
  });

  it("keeps a one-line description as typed, apart from the ends", () => {
    expect(descriptionToSend("  A jacket, cut once.  ")).toBe("A jacket, cut once.");
  });

  it("sends no description as null, not as an empty text", () => {
    for (const empty of ["", "   ", "\n\n", " \t\r\n "]) {
      expect(descriptionToSend(empty), JSON.stringify(empty)).toBeNull();
    }
  });
});
