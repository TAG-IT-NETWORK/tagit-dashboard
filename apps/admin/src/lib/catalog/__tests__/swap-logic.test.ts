import { describe, expect, it } from "vitest";

import { swapBlockedReason, swapOptions, swapOutcome } from "../swap-logic";

describe("swapOptions", () => {
  it("offers published products only, by name", () => {
    const t = (over: object) => ({
      id: "tpl_1",
      name: "Bag",
      status: "published",
      version: 1,
      brand: null,
      sku: null,
      ...over,
    });
    expect(
      swapOptions({
        templates: [
          t({}),
          t({ id: "tpl_2", name: "Apron", brand: "Acme", sku: "A-1" }),
          t({ id: "tpl_3", name: "Draft", status: "draft", version: 0 }),
          t({ id: "tpl_4", name: "Old", status: "archived", version: 2 }),
          t({ id: "tpl_5", name: "Edited", status: "draft", version: 2 }),
          null,
        ],
      }),
    ).toEqual([
      { id: "tpl_2", label: "Apron · Acme · A-1" },
      { id: "tpl_1", label: "Bag" },
      { id: "tpl_5", label: "Edited" },
    ]);
    expect(swapOptions({ error: "x" })).toBeNull();
  });
});

describe("swapBlockedReason", () => {
  it("allows a linked item and explains every other state", () => {
    for (const ok of [2, 3, 4]) expect(swapBlockedReason(ok)).toBeNull();
    expect(swapBlockedReason(1)).toMatch(/no chip/);
    expect(swapBlockedReason(5)).toMatch(/reported/);
    expect(swapBlockedReason(6)).toMatch(/retired/);
    expect(swapBlockedReason(null)).not.toBeNull();
  });
});

describe("swapOutcome", () => {
  it("never says an item shows the product before it does", () => {
    const b = { ok: true, productName: "Bag", changed: true };
    expect(swapOutcome({ ...b, live: true }, true).text).toBe(
      "This item now shows Bag. The chip is the same.",
    );
    expect(swapOutcome({ ...b, live: false }, true).text).toMatch(
      /will show it in about 15 minutes/,
    );
    expect(swapOutcome({ ...b, live: true, changed: false }, true).text).toMatch(
      /already shows Bag/,
    );
  });

  it("shows the server's sentence, not its code", () => {
    expect(
      swapOutcome({ error: "ITEM_LISTED", message: "This item is for sale." }, false),
    ).toMatchObject({ ok: false, text: "This item is for sale." });
    expect(swapOutcome({ ok: true }, false).ok).toBe(false);
    expect(swapOutcome(null, false).text).toBe("The swap failed.");
  });
});
