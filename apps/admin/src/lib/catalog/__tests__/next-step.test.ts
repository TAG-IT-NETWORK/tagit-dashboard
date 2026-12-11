import { describe, expect, it } from "vitest";

import { templateNextStep } from "../next-step";
import type { PublishState } from "../template-logic";
import type { TemplateDto } from "../template-types";

/** ADMIN-UX-1: what the product page offers after it. */

const COMPLETE: TemplateDto = {
  id: "tpl_1",
  slug: "visora-one",
  status: "published",
  version: 1,
  name: "Visora One",
  brand: "Visora",
  model: "One",
  sku: "VS-ONE-001",
  category: "Eyewear",
  origin: "US",
  description: "Glasses.",
  attributes: [
    {
      trait_type: "media:hero",
      value:
        "https://media.tagit.network/i/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/hero.webp",
    },
  ],
  priceUsdc6: null,
  msrpAmount: null,
  msrpCurrency: null,
  businessId: "visora",
  createdBy: "staff@example",
  createdAt: "2026-12-07T00:00:00Z",
  updatedAt: "2026-12-07T00:00:00Z",
  itemsCount: 0,
};
const state = (over: Partial<PublishState> = {}): PublishState => ({
  latestVersion: 1,
  workingDirty: false,
  itemsDrift: "info",
  ...over,
});

describe("templateNextStep", () => {
  it("never published: publish first", () => {
    const next = templateNextStep(
      { ...COMPLETE, status: "draft", version: 0 },
      state({ latestVersion: 0, itemsDrift: "none" }),
    );
    expect(next?.kind).toBe("publish");
    expect(next?.detail).toContain("Press Publish");
  });

  it("never published and incomplete: says how many parts are missing", () => {
    const next = templateNextStep(
      { ...COMPLETE, status: "draft", version: 0, sku: null, origin: null },
      state({ latestVersion: 0, itemsDrift: "none" }),
    );
    expect(next?.kind).toBe("publish");
    expect(next?.detail).toContain("the 2 things still to add");
  });

  it("published with no items: make items", () => {
    const next = templateNextStep(COMPLETE, state());
    expect(next).toMatchObject({ kind: "make-items", title: "Next: make items" });
    expect(next?.detail).toContain("v1 is published");
  });

  it("published with items: make more, and the station holds what waits for a tag", () => {
    const next = templateNextStep({ ...COMPLETE, itemsCount: 3 }, state());
    expect(next?.kind).toBe("make-more");
    expect(next?.detail).toContain("3 items made");
    expect(next?.detail).toContain("Binding Station");
  });

  it("warns when the working copy has unpublished changes", () => {
    const next = templateNextStep(COMPLETE, state({ workingDirty: true }));
    expect(next?.detail).toContain("not published yet");
  });

  it("archived: nothing", () => {
    expect(templateNextStep({ ...COMPLETE, status: "archived" }, state())).toBeNull();
  });
});
