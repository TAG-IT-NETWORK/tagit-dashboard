import { describe, expect, it, vi } from "vitest";

// The form imports its server actions; the hint text needs none of them.
vi.mock("@/app/(brand)/products/actions", () => ({
  publishProduct: vi.fn(),
  saveProduct: vi.fn(),
}));

import { PRODUCT_FIELD_HINTS } from "@/components/product-form";

// 2026-12-09: a Manager changed the product's price and expected the item on
// sale to change with it. It does not: the product's price is only where a new
// sale starts; an item's own price is changed on the Items page. Words
// approved by Artem the same day.
describe("the product's price hint", () => {
  it("says the price is only the starting price and where an item's price is changed", () => {
    expect(PRODUCT_FIELD_HINTS.price).toBe(
      "In US dollars, like 29.99. Leave empty for no price. The starting price for items you put on sale. Items already on sale keep their price. Change it on the Items page.",
    );
  });
});
