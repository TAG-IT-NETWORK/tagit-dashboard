// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  BRAND_LINKS,
  brandError,
  cardSwitch,
  describeAssign,
  domainListProblem,
  isValidBrandId,
  isWalletOrEmpty,
  linkProblem,
  MAX_LINK_DOMAINS,
  parseAssignOutcome,
  parseBrands,
  parseDomainList,
  suggestBrandId,
  unassignedTemplates,
} from "../brands";

/** TAP-T16: what the Brands page reads and says. */

describe("parseBrands", () => {
  it("keeps the fields it knows, and turns an empty value into none", () => {
    expect(
      parseBrands([
        {
          id: "aurora",
          name: "Aurora",
          logoUrl: "",
          treasuryWallet: "0xabc",
          defaultMintRecipient: null,
          secret: "x",
        },
      ]),
    ).toEqual([
      {
        id: "aurora",
        name: "Aurora",
        logoUrl: null,
        treasuryWallet: "0xabc",
        defaultMintRecipient: null,
        cardCheckout: false,
        linkDomains: [],
        returnUrl: null,
        warrantyUrl: null,
        repairUrl: null,
        storeUrl: null,
      },
    ]);
  });

  it("reads the after-sale links, and anything odd as none", () => {
    const [brand] = parseBrands([
      {
        id: "aura",
        name: "Aura",
        linkDomains: ["aura.example", 7, "", null, "shop.aura.example"],
        returnUrl: "https://help.aura.example/returns",
        warrantyUrl: "",
        repairUrl: 12,
        storeUrl: "https://shop.aura.example/",
      },
    ]);
    expect(brand).toMatchObject({
      linkDomains: ["aura.example", "shop.aura.example"],
      returnUrl: "https://help.aura.example/returns",
      warrantyUrl: null,
      repairUrl: null,
      storeUrl: "https://shop.aura.example/",
    });
    expect(
      parseBrands([{ id: "a", name: "A", linkDomains: "aura.example" }])[0]!.linkDomains,
    ).toEqual([]);
  });

  it("reads card payments as on only for a real true", () => {
    const read = (cardCheckout: unknown) =>
      parseBrands([{ id: "a", name: "A", cardCheckout }])[0]!.cardCheckout;
    expect(read(true)).toBe(true);
    for (const value of [false, undefined, null, "true", "on", 1, {}]) {
      expect(read(value), String(value)).toBe(false);
    }
  });

  it("drops rows without an id or a name, and anything that is not a list", () => {
    expect(parseBrands([{ id: "a" }, { name: "B" }, null, "x", { id: 5, name: "N" }])).toEqual([]);
    for (const value of [undefined, null, {}, "list", 3]) expect(parseBrands(value)).toEqual([]);
  });
});

describe("the card payments switch", () => {
  const brand = (extra: Record<string, unknown> = {}) =>
    parseBrands([{ id: "aura", name: "Aura Skin", defaultMintRecipient: "0xabc", ...extra }])[0]!;

  it("offers to switch on while off, and says what is offered today", () => {
    const words = cardSwitch(brand());
    expect(words.turnOn).toBe(true);
    expect(words.blocked).toBeNull();
    expect(words.state).toMatch(/^Off\./);
    expect(words.action).toBe("Turn card payments on");
    expect(words.confirm).toContain("Aura Skin");
    expect(words.confirm).toMatch(/test cards/i);
    expect(words.done).toBe("Card payments are now on for Aura Skin.");
  });

  it("offers to switch off while on", () => {
    const words = cardSwitch(brand({ cardCheckout: true }));
    expect(words.turnOn).toBe(false);
    expect(words.blocked).toBeNull();
    expect(words.state).toMatch(/^On\./);
    expect(words.action).toBe("Turn card payments off");
    expect(words.confirm).toMatch(/already made is still completed/);
    expect(words.done).toBe("Card payments are now off for Aura Skin.");
  });

  it("cannot be switched on before the brand's own wallet is on record, and says why", () => {
    const words = cardSwitch(brand({ defaultMintRecipient: null }));
    expect(words.turnOn).toBe(true);
    expect(words.blocked).toMatch(/wallet that receives the brand's new items/);
  });

  it("can always be switched off, wallet or no wallet", () => {
    expect(
      cardSwitch(brand({ cardCheckout: true, defaultMintRecipient: null })).blocked,
    ).toBeNull();
  });

  it("never says a technical word", () => {
    for (const b of [
      brand(),
      brand({ cardCheckout: true }),
      brand({ defaultMintRecipient: null }),
    ]) {
      const all = Object.values(cardSwitch(b)).join(" ");
      expect(all).not.toMatch(/stripe|checkout|mint|token|businessId|cardCheckout|api/i);
    }
  });
});

describe("unassignedTemplates", () => {
  it("offers a template only when the answer says it has no brand", () => {
    expect(
      unassignedTemplates([
        { id: "t1", name: "One", sku: "S", status: "published", businessId: null },
        { id: "t2", name: "Two", businessId: "aurora" },
        { id: "t3", name: "Three" },
        { id: "t4", businessId: null },
        { id: "t5", name: "Five", businessId: "" },
      ]),
    ).toEqual([
      { id: "t1", name: "One", sku: "S", status: "published" },
      { id: "t4", name: "t4", sku: null, status: "draft" },
    ]);
  });
});

describe("a new brand's id", () => {
  it("is suggested from the name", () => {
    expect(suggestBrandId("Aurora Skin Co.")).toBe("aurora-skin-co");
    expect(suggestBrandId("  L'Oréal  Paris ")).toBe("l-oreal-paris");
    expect(suggestBrandId("---")).toBe("");
    expect(suggestBrandId("x".repeat(100))).toHaveLength(63);
  });

  it("is valid exactly as tagit-services takes it", () => {
    for (const id of ["ab", "aurora", "aurora-skin-2", "9lives", "a".repeat(63)]) {
      expect(isValidBrandId(id)).toBe(true);
    }
    for (const id of ["", "a", "Aurora", "au rora", "-aurora", "aurora_skin", "a".repeat(64)]) {
      expect(isValidBrandId(id)).toBe(false);
    }
  });
});

describe("isWalletOrEmpty", () => {
  it("takes nothing, or forty hex characters after 0x", () => {
    expect(isWalletOrEmpty("")).toBe(true);
    expect(isWalletOrEmpty(`0x${"aB".repeat(20)}`)).toBe(true);
    for (const value of [
      "0x123",
      `${"a".repeat(40)}`,
      `0x${"g".repeat(40)}`,
      `0x${"a".repeat(41)}`,
      " ",
    ]) {
      expect(isWalletOrEmpty(value)).toBe(false);
    }
  });
});

describe("brandError", () => {
  it("says something a person can act on, and never just a code", () => {
    const codes = [
      "BUSINESS_EXISTS",
      "UNKNOWN_BUSINESS",
      "NOT_FOUND",
      "PLATFORM_ONLY",
      "FORBIDDEN",
      "VALIDATION_ERROR",
      "INVALID_REQUEST",
      "UNAUTHENTICATED",
      "UPSTREAM_FAILED",
      undefined,
      { x: 1 },
    ];
    for (const code of codes) {
      const sentence = brandError(code, 500);
      expect(sentence).toMatch(/^[A-Z].*\.$/);
      expect(sentence).not.toMatch(/[A-Z]{3,}_[A-Z]/);
    }
    expect(brandError("BUSINESS_EXISTS", 409)).toContain("already exists");
    expect(brandError("anything else", 502)).toContain("502");
  });
});

describe("what an assign did", () => {
  const outcome = (over: Record<string, unknown> = {}) =>
    parseAssignOutcome({
      ok: true,
      templates: { assigned: [], skipped: [] },
      items: { assigned: [], skipped: [] },
      listings: 0,
      ...over,
    })!;

  it("is not read from an answer that is not ok", () => {
    expect(parseAssignOutcome({ ok: false, error: "PLATFORM_ONLY" })).toBeNull();
    expect(parseAssignOutcome(null)).toBeNull();
  });

  it("is read defensively", () => {
    expect(
      parseAssignOutcome({
        ok: true,
        templates: { assigned: ["a", 5], skipped: [{ id: "b" }, { id: "c", reason: "has_brand" }] },
      }),
    ).toEqual({
      templates: { assigned: ["a"], skipped: [{ id: "c", reason: "has_brand" }] },
      items: { assigned: [], skipped: [] },
      listings: 0,
    });
  });

  it("is told in plain sentences, singular and plural", () => {
    expect(
      describeAssign(outcome({ templates: { assigned: ["t1"], skipped: [] } }), "Aurora"),
    ).toEqual(["1 product now belongs to Aurora, with every item made from it."]);
    expect(
      describeAssign(outcome({ templates: { assigned: ["t1", "t2"], skipped: [] } }), "Aurora"),
    ).toEqual(["2 products now belong to Aurora, with every item made from them."]);
    expect(describeAssign(outcome({ items: { assigned: ["10"], skipped: [] } }), "Aurora")).toEqual(
      ["1 single item now belongs to Aurora."],
    );
  });

  it("says so when nothing moved, and why each thing was left", () => {
    expect(
      describeAssign(
        outcome({
          templates: {
            assigned: [],
            skipped: [
              { id: "t1", reason: "has_brand" },
              { id: "t2", reason: "not_found" },
            ],
          },
          items: {
            assigned: [],
            skipped: [
              { id: "4", reason: "has_template" },
              { id: "5", reason: "new_reason" },
            ],
          },
        }),
        "Aurora",
      ),
    ).toEqual([
      "Nothing was moved.",
      "t1 already belongs to a brand.",
      "t2 was not found.",
      "4 belongs to a product; give the product instead.",
      "5 was left as it is.",
    ]);
  });
});

// ── Logo upload (TAP-T17) ────────────────────────────────────────────────────

import { LOGO_MAX_BYTES, isShowableLogo, logoFileProblem, logoUrlFromUpload } from "../brands";

describe("logoFileProblem", () => {
  it("accepts PNG, JPG and WebP within the size limit", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) {
      expect(logoFileProblem({ type, size: 1 })).toBeNull();
      expect(logoFileProblem({ type, size: LOGO_MAX_BYTES })).toBeNull();
    }
  });

  it("refuses other kinds of file, in words", () => {
    for (const type of [
      "image/svg+xml",
      "image/heic",
      "image/gif",
      "application/pdf",
      "text/html",
      "",
    ]) {
      expect(logoFileProblem({ type, size: 10 }), type).toMatch(/PNG, JPG or WebP/);
    }
  });

  it("refuses a file over the limit and an empty file", () => {
    expect(logoFileProblem({ type: "image/png", size: LOGO_MAX_BYTES + 1 })).toMatch(
      /over 4\.5 MB/,
    );
    expect(logoFileProblem({ type: "image/png", size: 0 })).toMatch(/empty/);
  });
});

describe("isShowableLogo", () => {
  it("is true for a plain https address", () => {
    expect(isShowableLogo("https://media.tagit.network/i/abc/sm.webp")).toBe(true);
  });

  it("is false for everything else", () => {
    for (const bad of [
      "http://media.tagit.network/i/abc/sm.webp",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "/i/abc/sm.webp",
      "//evil.example/a.png",
      "https://user:pass@evil.example/a.png",
      "https://user@evil.example/a.png",
      "not an address",
      "",
      null,
      undefined,
      7,
      `https://a.example/${"x".repeat(500)}`,
    ]) {
      expect(isShowableLogo(bad), String(bad)).toBe(false);
    }
  });
});

describe("logoUrlFromUpload", () => {
  const urls = {
    orig: "https://media.tagit.network/i/abc/orig.webp",
    lg: "https://media.tagit.network/i/abc/lg.webp",
    md: "https://media.tagit.network/i/abc/md.webp",
    sm: "https://media.tagit.network/i/abc/sm.webp",
    t: "https://media.tagit.network/i/abc/t.webp",
  };

  it("takes the small copy, never the cropped thumbnail", () => {
    expect(logoUrlFromUpload({ ok: true, media: [{ sha256: "abc", urls }] })).toBe(urls.sm);
  });

  it("falls back to a larger copy when the small one is missing or unsafe", () => {
    expect(logoUrlFromUpload({ ok: true, media: [{ urls: { ...urls, sm: undefined } }] })).toBe(
      urls.md,
    );
    expect(
      logoUrlFromUpload({
        ok: true,
        media: [{ urls: { ...urls, sm: "http://x/sm.webp", md: 7 } }],
      }),
    ).toBe(urls.lg);
    expect(logoUrlFromUpload({ ok: true, media: [{ urls: { t: urls.t } }] })).toBeNull();
  });

  it("is null for an answer that is not a successful upload", () => {
    for (const bad of [
      null,
      undefined,
      "ok",
      {},
      { ok: true },
      { ok: true, media: [] },
      { ok: true, media: {} },
      { ok: true, media: [{}] },
      { ok: true, media: [{ urls: null }] },
      { ok: true, media: [{ urls: { sm: "javascript:alert(1)" } }] },
      { ok: false, media: [{ urls }] },
      { media: [{ urls }] },
    ]) {
      expect(logoUrlFromUpload(bad)).toBeNull();
    }
  });
});

/**
 * After-sale links (RESET-13, RESET-20): what staff type, and what the form
 * tells them before tagit-services checks the same rules again.
 */
describe("the brand's domain list, as typed", () => {
  it("splits on commas, spaces and new lines, lower case, once each, in order", () => {
    expect(parseDomainList(" Shop.Aura.example,aura.example\n aura.EXAMPLE ,, ")).toEqual([
      "aura.example",
      "shop.aura.example",
    ]);
    expect(parseDomainList("")).toEqual([]);
  });

  it("is fine for plain names", () => {
    expect(domainListProblem(["aura.example", "shop.aura.example"])).toBeNull();
    expect(domainListProblem([])).toBeNull();
  });

  it.each([
    "https://aura.example",
    "aura.example/returns",
    "aura.example:443",
    "localhost",
    "203.0.113.7",
    "*.aura.example",
  ])("says what is wrong with %s", (entry) => {
    expect(domainListProblem([entry])).toContain(entry);
  });

  it("takes at most ten", () => {
    const eleven = Array.from({ length: MAX_LINK_DOMAINS + 1 }, (_, i) => `brand${i}.example`);
    expect(domainListProblem(eleven)).toContain("At most");
    expect(domainListProblem(eleven.slice(0, MAX_LINK_DOMAINS))).toBeNull();
  });
});

describe("one after-sale link, as typed", () => {
  const LIST = ["aura.example"];

  it("is fine empty (that clears it), on the domain, or on a name under it", () => {
    expect(linkProblem("", LIST)).toBeNull();
    expect(linkProblem("   ", LIST)).toBeNull();
    expect(linkProblem("https://aura.example/returns", LIST)).toBeNull();
    expect(linkProblem(" https://help.aura.example/r?src=tag ", LIST)).toBeNull();
  });

  it.each<[string, string]>([
    ["http://aura.example/returns", "https://"],
    ["aura.example/returns", "https://"],
    ["javascript:alert(1)", "https://"],
    ["https://user:pw@aura.example/", "user name"],
    ["https://aura.example:8443/", "port"],
    ["https://aura.example/returns#top", "#"],
    ["https://returns.example/", "brand's domains"],
    ["https://aura.example.evil.example/", "brand's domains"],
    ["https://notaura.example/", "brand's domains"],
  ])("says what is wrong with %s", (typed, word) => {
    expect(linkProblem(typed, LIST)).toContain(word);
  });

  it("asks for the domain first when the list is empty", () => {
    expect(linkProblem("https://aura.example/", [])).toContain("list first");
  });

  it("names the four links in the order the tap page shows them", () => {
    expect(BRAND_LINKS.map((link) => link.field)).toEqual([
      "returnUrl",
      "warrantyUrl",
      "repairUrl",
      "storeUrl",
    ]);
  });
});
