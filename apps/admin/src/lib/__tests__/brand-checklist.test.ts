import { describe, expect, it } from "vitest";

import {
  actingBrandNext,
  brandChecklist,
  checklistProgress,
  countTeamByBrand,
  nextCheck,
  parseProductSummaries,
  setupComplete,
  unknownRows,
  type ProductSummary,
} from "../brand-checklist";
import type { Brand } from "../brands";

/** ADMIN-UX-1: a brand's set-up checklist and the acting-brand next step. */

const WALLET = "0x52908400098527886E0F7030069857D2E4169EE7";
const NEW_BRAND: Brand = {
  id: "visora",
  name: "Visora",
  logoUrl: null,
  treasuryWallet: null,
  defaultMintRecipient: null,
  cardCheckout: false,
  linkDomains: [],
  returnUrl: null,
  warrantyUrl: null,
  repairUrl: null,
  storeUrl: null,
};
const READY: Brand = {
  ...NEW_BRAND,
  logoUrl: "https://media.example/logo.png",
  treasuryWallet: WALLET,
  defaultMintRecipient: WALLET,
  cardCheckout: true,
  linkDomains: ["visora.example"],
  returnUrl: "https://visora.example/returns",
};
const product = (over: Partial<ProductSummary> = {}): ProductSummary => ({
  id: "tpl_1",
  name: "Visora One",
  businessId: "visora",
  status: "published",
  version: 1,
  itemsCount: 3,
  ...over,
});
const state = (rows: ReturnType<typeof brandChecklist>, key: string) =>
  rows.find((r) => r.key === key)?.state;

describe("brandChecklist", () => {
  it("a new brand starts with the wallets, and nothing is done", () => {
    const rows = brandChecklist(NEW_BRAND, { teamCount: 0, products: [] });
    expect(rows.map((r) => r.key)).toEqual([
      "wallets",
      "links",
      "team",
      "product",
      "items",
      "logo",
      "card",
    ]);
    expect(nextCheck(rows)?.key).toBe("wallets");
    expect(checklistProgress(rows)).toEqual({ done: 0, of: 6 });
    // Card payments are optional: off is not "to do".
    expect(state(rows, "card")).toBe("optional");
  });

  it("one wallet is not enough", () => {
    const rows = brandChecklist(
      { ...NEW_BRAND, treasuryWallet: WALLET },
      { teamCount: 0, products: [] },
    );
    expect(state(rows, "wallets")).toBe("todo");
    expect(rows[0].note).toContain("1 of 2");
  });

  it("the wallet note asks for a check with the brand and a test payment", () => {
    const rows = brandChecklist(NEW_BRAND, { teamCount: 0, products: [] });
    expect(rows[0].note).toContain("test payment");
  });

  it("after-sale links need a domain and at least one link", () => {
    const domainOnly = brandChecklist(
      { ...NEW_BRAND, linkDomains: ["visora.example"] },
      { teamCount: 0, products: [] },
    );
    expect(state(domainOnly, "links")).toBe("todo");
    expect(state(brandChecklist(READY, { teamCount: 0, products: [] }), "links")).toBe("done");
  });

  it("counts only this brand's products and items", () => {
    const rows = brandChecklist(NEW_BRAND, {
      teamCount: 1,
      products: [product({ businessId: "halvern", itemsCount: 9 })],
    });
    expect(state(rows, "product")).toBe("todo");
    expect(state(rows, "items")).toBe("todo");
  });

  it("an unpublished or archived product is not a published one", () => {
    const draft = brandChecklist(NEW_BRAND, {
      teamCount: 1,
      products: [product({ version: 0, itemsCount: 0 })],
    });
    expect(state(draft, "product")).toBe("todo");
    expect(draft.find((r) => r.key === "product")?.note).toBe("1 not published yet.");
    const archived = brandChecklist(NEW_BRAND, {
      teamCount: 1,
      products: [product({ status: "archived", itemsCount: 0 })],
    });
    expect(state(archived, "product")).toBe("todo");
  });

  it("what could not be read is 'unknown', never 'to do' or 'done'", () => {
    const rows = brandChecklist(READY, { teamCount: null, products: null });
    expect(state(rows, "team")).toBe("unknown");
    expect(state(rows, "product")).toBe("unknown");
    expect(state(rows, "items")).toBe("unknown");
    // Unknown rows are never the next step.
    expect(nextCheck(rows)).toBeNull();
  });

  it("a fully set-up brand has no next step", () => {
    const rows = brandChecklist(READY, { teamCount: 2, products: [product()] });
    expect(nextCheck(rows)).toBeNull();
    expect(checklistProgress(rows)).toEqual({ done: 7, of: 7 });
    expect(setupComplete(rows)).toBe(true);
    expect(unknownRows(rows)).toEqual([]);
  });

  it("nothing left to do is not 'set up' while some rows are unknown (Codex, #126)", () => {
    const rows = brandChecklist(READY, { teamCount: null, products: null });
    expect(nextCheck(rows)).toBeNull();
    expect(setupComplete(rows)).toBe(false);
    expect(unknownRows(rows).map((r) => r.key)).toEqual(["team", "product", "items"]);
  });

  it("card payments left off do not stop a brand from being set up", () => {
    const rows = brandChecklist(
      { ...READY, cardCheckout: false },
      { teamCount: 1, products: [product()] },
    );
    expect(setupComplete(rows)).toBe(true);
  });
});

describe("parseProductSummaries", () => {
  it("reads the product list and drops rows without an id", () => {
    expect(
      parseProductSummaries({
        ok: true,
        templates: [
          { id: "tpl_1", name: "One", businessId: "visora", status: "draft", version: 0 },
          { name: "no id" },
          { id: "tpl_2", status: "published", version: 2, itemsCount: 4, businessId: null },
        ],
      }),
    ).toEqual([
      {
        id: "tpl_1",
        name: "One",
        businessId: "visora",
        status: "draft",
        version: 0,
        itemsCount: undefined,
      },
      {
        id: "tpl_2",
        name: "tpl_2",
        businessId: null,
        status: "published",
        version: 2,
        itemsCount: 4,
      },
    ]);
  });

  it("is null for anything that is not a list", () => {
    expect(parseProductSummaries(null)).toBeNull();
    expect(parseProductSummaries({ ok: false, error: "x" })).toBeNull();
  });
});

describe("countTeamByBrand", () => {
  it("counts brand users and leaves staff out", () => {
    const counts = countTeamByBrand({
      ok: true,
      users: [
        { email: "a@x", businessId: "visora" },
        { email: "b@x", businessId: "visora" },
        { email: "c@x", businessId: null },
        { email: "d@x", businessId: "halvern" },
      ],
    });
    expect(counts?.get("visora")).toBe(2);
    expect(counts?.get("halvern")).toBe(1);
    expect(counts?.size).toBe(2);
  });

  it("is null for anything that is not a roster", () => {
    expect(countTeamByBrand({ ok: false })).toBeNull();
  });
});

describe("actingBrandNext", () => {
  it("walks from no product to the binding station", () => {
    expect(actingBrandNext([], "/brands")).toEqual({
      label: "Add the first product",
      href: "/catalog",
    });
    expect(actingBrandNext([product({ version: 0, itemsCount: 0 })], "/brands")).toEqual({
      label: "Publish Visora One",
      href: "/catalog/tpl_1",
    });
    expect(actingBrandNext([product({ itemsCount: 0 })], "/brands")).toEqual({
      label: "Make items: Visora One",
      href: "/catalog/tpl_1/batch",
    });
    expect(actingBrandNext([product()], "/brands")).toEqual({
      label: "Binding Station",
      href: "/station",
    });
  });

  it("is hidden on the page it points to, and when the list could not be read", () => {
    expect(actingBrandNext([product()], "/station")).toBeNull();
    expect(actingBrandNext([product({ itemsCount: 0 })], "/catalog/tpl_1/batch")).toBeNull();
    expect(actingBrandNext(null, "/brands")).toBeNull();
  });

  it("ignores archived products", () => {
    expect(actingBrandNext([product({ status: "archived" })], "/brands")?.href).toBe("/catalog");
  });
});
