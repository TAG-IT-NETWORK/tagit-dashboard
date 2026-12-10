import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MakeProposal, SaleProposal } from "@/lib/assistant/proposal";

/**
 * Ask TAG IT's tools: they read only the session's brand, the propose_ tools
 * change nothing, and a bad input or a failed read never throws.
 */

const services = vi.hoisted(() => ({
  getBrandCustomers: vi.fn(),
  getBrandProduct: vi.fn(),
  getBrandProductItems: vi.fn(),
  getBrandProducts: vi.fn(),
  getBrandSales: vi.fn(),
  getBrandSummary: vi.fn(),
  getBrandTaps: vi.fn(),
  getBrandTeam: vi.fn(),
  // Never called by a tool: present so a call would be seen.
  setBrandItemSale: vi.fn(),
  reportBrandItem: vi.fn(),
  updateBrandProduct: vi.fn(),
  publishBrandProduct: vi.fn(),
  createBrandRun: vi.fn(),
  startBrandRun: vi.fn(),
  addBrandTeamMember: vi.fn(),
}));
vi.mock("@/lib/brand-services", () => services);

const { ASSISTANT_TOOLS, runTool } = await import("@/lib/assistant/tools");

type Role = "viewer" | "operator" | "admin";
const session = (role: Role = "admin") =>
  ({ email: "boss@visora.test", role, brandId: "visora" }) as never;

const WRITES = [
  "setBrandItemSale",
  "reportBrandItem",
  "updateBrandProduct",
  "publishBrandProduct",
  "createBrandRun",
  "startBrandRun",
  "addBrandTeamMember",
] as const;

const item = (number: string, state: string, price: string | null = null) => ({
  number,
  serial: null,
  state,
  price,
  changed: "Dec 8, 2026",
});

beforeEach(() => {
  vi.clearAllMocks();
  services.getBrandProducts.mockResolvedValue({
    loaded: true,
    products: [
      {
        id: "tpl_1",
        name: "Visora One",
        model: null,
        sku: null,
        category: null,
        status: "published",
        price: "$499.00",
        items: 3,
      },
      {
        id: "tpl_2",
        name: "Visora Sport",
        model: null,
        sku: null,
        category: null,
        status: "draft",
        price: null,
        items: 0,
      },
      {
        id: "tpl_3",
        name: "Visora Lite",
        model: null,
        sku: null,
        category: null,
        status: "published",
        price: "$299.00",
        items: 2,
      },
    ],
  });
  services.getBrandProductItems.mockImplementation(async (_s: unknown, id: string) =>
    id === "tpl_1"
      ? {
          loaded: true,
          items: [
            item("67", "ready"),
            item("68", "with-customer"),
            item("69", "for-sale", "$499.00"),
          ],
          next: null,
        }
      : {
          loaded: true,
          items: [item("70", "ready"), item("71", "for-sale", "$299.00")],
          next: null,
        },
  );
  services.getBrandProduct.mockImplementation(async (_s: unknown, id: string) =>
    id === "tpl_1"
      ? {
          id,
          values: {
            name: "Visora One",
            model: "",
            sku: "",
            category: "",
            origin: "",
            description: "Smart glasses",
            price: "499",
          },
          state: "live",
          photoUrl: null,
          hasBrandName: true,
          attributes: [],
          missing: [],
          publishedCategory: null,
        }
      : null,
  );
});

describe("the tool list", () => {
  it("streams every input and takes no brand anywhere", () => {
    for (const tool of ASSISTANT_TOOLS) {
      expect(tool.eager_input_streaming, tool.name).toBe(true);
      const props = Object.keys((tool.input_schema.properties ?? {}) as object);
      expect(
        props.some((p) => /brand|business/i.test(p)),
        tool.name,
      ).toBe(false);
    }
  });
});

describe("reads stay on the session's brand", () => {
  it("passes the session, and ignores a brand named in the input", async () => {
    const me = session("viewer");
    const out = await runTool(me, "list_products", { brandId: "halvern", businessId: "halvern" });
    expect(out.isError).toBe(false);
    expect(services.getBrandProducts).toHaveBeenCalledWith(me);
    expect(JSON.parse(out.content).products.map((p: { name: string }) => p.name)).toEqual([
      "Visora One",
      "Visora Sport",
      "Visora Lite",
    ]);
  });

  it("finds an item across products and skips products with no items", async () => {
    const out = await runTool(session(), "find_item", { item: "71" });
    expect(JSON.parse(out.content)).toMatchObject({
      item: "71",
      productId: "tpl_3",
      state: "For sale",
    });
    const asked = services.getBrandProductItems.mock.calls.map((c) => c[1]);
    expect(asked).not.toContain("tpl_2");
  });

  it("refuses another brand's product the way the pages do", async () => {
    const out = await runTool(session(), "get_product", { product_id: "tpl_9" });
    expect(out.isError).toBe(true);
    expect(services.getBrandProductItems).not.toHaveBeenCalled();
  });

  it("shows the team only to a Manager, and as counts", async () => {
    services.getBrandTeam.mockResolvedValue([
      { email: "a@visora.test", role: "admin" },
      { email: "b@visora.test", role: "viewer" },
    ]);
    const refused = await runTool(session("operator"), "get_team", {});
    expect(refused.isError).toBe(true);
    expect(services.getBrandTeam).not.toHaveBeenCalled();
    const out = await runTool(session("admin"), "get_team", {});
    expect(out.content).not.toContain("@");
    expect(JSON.parse(out.content)).toMatchObject({
      people: 2,
      byRole: { Manager: 1, "View only": 1 },
    });
  });

  it("never says crypto: a payment not by card is paid another way", async () => {
    services.getBrandSales.mockResolvedValue({
      sales: [
        {
          key: "1",
          item: "69",
          name: "Visora One",
          price: "499.00",
          method: "crypto",
          state: "sold",
          at: "2026-12-08T10:00:00Z",
        },
        {
          key: "2",
          item: "71",
          name: "Visora Lite",
          price: "299.00",
          method: "card",
          state: "refunded",
          at: "2026-12-07T10:00:00Z",
        },
      ],
      next: null,
    });
    const out = await runTool(session("viewer"), "list_sales", { limit: 5 });
    expect(out.content).not.toMatch(/crypto/i);
    expect(JSON.parse(out.content).sales[0]).toMatchObject({
      price: "$499.00",
      paid: "Paid another way",
      date: "8 December 2026",
    });
  });
});

describe("drafted changes change nothing", () => {
  it("drafts a new price for an item on sale, with the product from the lookup", async () => {
    const out = await runTool(session("admin"), "propose_price_change", {
      item: "69",
      price: "$1,449.5",
      productId: "tpl_3", // ignored: the item's own product is used
    });
    expect(out.isError).toBe(false);
    expect(out.proposal).toEqual({
      intent: "reprice",
      item: "69",
      productId: "tpl_1",
      productName: "Visora One",
      price: "1449.50",
      currentPrice: "$499.00",
    });
    for (const write of WRITES) expect(services[write], write).not.toHaveBeenCalled();
  });

  it("drafts putting a ready item on sale and taking an item off sale", async () => {
    const list = await runTool(session("admin"), "propose_put_on_sale", { item: 67, price: 449 });
    expect(list.proposal).toMatchObject({ intent: "list", item: "67", price: "449.00" });
    const delist = await runTool(session("admin"), "propose_take_off_sale", { item: "69" });
    expect(delist.proposal).toMatchObject({ intent: "delist", item: "69", price: null });
    for (const write of WRITES) expect(services[write], write).not.toHaveBeenCalled();
  });

  it.each([["viewer"], ["operator"]] as const)(
    "drafts nothing for the role %s, and reads nothing",
    async (role) => {
      const out = await runTool(session(role), "propose_price_change", {
        item: "69",
        price: "449",
      });
      expect(out.isError).toBe(true);
      expect(out.proposal).toBeNull();
      expect(services.getBrandProducts).not.toHaveBeenCalled();
    },
  );

  it("drafts nothing when the item is in the wrong state, missing, or the price is bad", async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["propose_put_on_sale", { item: "69", price: "449" }], // already on sale
      ["propose_price_change", { item: "67", price: "449" }], // not on sale
      ["propose_take_off_sale", { item: "68" }], // with a customer
      ["propose_price_change", { item: "69", price: "499" }], // same price
      ["propose_price_change", { item: "999", price: "449" }], // not this brand's
      ["propose_price_change", { item: "69", price: "0" }],
      ["propose_price_change", { item: "69", price: "2000000" }],
      ["propose_price_change", { item: "69", price: "lots" }],
      ["propose_price_change", { item: "6 9", price: "449" }],
      ["propose_price_change", { item: "-1", price: "449" }],
    ];
    for (const [name, input] of cases) {
      const out = await runTool(session("admin"), name, input);
      expect(out.isError, `${name} ${JSON.stringify(input)}`).toBe(true);
      expect(out.proposal).toBeNull();
    }
    for (const write of WRITES) expect(services[write], write).not.toHaveBeenCalled();
  });
});

describe("reading a price", () => {
  it("takes thousands commas and a dollar sign, and refuses a decimal comma or a rounded number", async () => {
    const draft = (price: unknown) =>
      runTool(session("admin"), "propose_price_change", { item: "69", price });
    const priceOf = async (price: unknown) =>
      ((await draft(price)).proposal as SaleProposal | null)?.price;
    expect(await priceOf("1,449.50")).toBe("1449.50");
    expect(await priceOf("$ 449")).toBe("449.00");
    expect(await priceOf(449.5)).toBe("449.50");
    for (const bad of ["449,50", "4,49", "1,4490", 449.555, "449.555"]) {
      const out = await draft(bad);
      expect(out.isError, String(bad)).toBe(true);
      expect(out.proposal).toBeNull();
    }
  });
});

describe("never throws", () => {
  it("turns a failed read, an unknown tool and a bad input into error results", async () => {
    services.getBrandTaps.mockRejectedValue(new Error("network"));
    const failed = await runTool(session(), "get_taps", {});
    expect(failed).toMatchObject({ isError: true });
    expect(JSON.parse(failed.content).error).toMatch(/could not be read/);
    expect((await runTool(session(), "drop_tables", {})).isError).toBe(true);
    expect((await runTool(session(), "list_products", "not an object")).isError).toBe(true);
    expect(
      (await runTool(session(), "list_items", { product_id: "tpl_1", state: "stolen" })).isError,
    ).toBe(true);
    expect((await runTool(session(), "list_sales", { limit: 500 })).isError).toBe(true);
  });
});

describe("a drafted run of new items", () => {
  const product = (over: Record<string, unknown> = {}) => ({
    id: "tpl_1",
    values: { name: "Visora One", category: "Eyewear" },
    state: "live",
    photoUrl: null,
    missing: [],
    publishedCategory: "Eyewear",
    ...over,
  });
  const draftRun = (input: Record<string, unknown>, role: Role = "admin") =>
    runTool(session(role), "propose_make_items", { product_id: "tpl_1", quantity: 40, ...input });

  it("drafts a run for a published product of this brand and sets nothing up", async () => {
    services.getBrandProduct.mockResolvedValue(product());
    const out = await draftRun({});
    expect(out.isError).toBe(false);
    expect(out.proposal).toEqual({
      kind: "make",
      productId: "tpl_1",
      productName: "Visora One",
      quantity: 40,
      facts: null,
      factsLeftOut: false,
    } satisfies MakeProposal);
    expect(out.step).toBe("Drafted a run of 40 items of Visora One");
    expect(out.content).toContain("Items cannot be un-made");
    expect(services.getBrandProduct).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: "visora" }),
      "tpl_1",
    );
    expect(await draftRun({ quantity: "1" })).toMatchObject({ proposal: { quantity: 1 } });
    expect(await draftRun({ quantity: 100 })).toMatchObject({ proposal: { quantity: 100 } });
    for (const write of WRITES) expect(services[write], write).not.toHaveBeenCalled();
  });

  it("refuses anyone but a Manager, before reading anything", async () => {
    for (const role of ["viewer", "operator"] as const) {
      const out = await draftRun({}, role);
      expect(out.isError, role).toBe(true);
      expect(out.proposal).toBeNull();
      expect(out.content).toContain("Only a Manager");
      // No card follows, so the step never says "Drafted".
      expect(out.step).toBe("Checked a run of 40 items");
    }
    const sale = await runTool(session("viewer"), "propose_price_change", {
      item: "69",
      price: "449",
    });
    expect(sale.step).toBe("Checked item 69");
    expect(services.getBrandProduct).not.toHaveBeenCalled();
  });

  it("refuses a quantity outside 1 to 100, or not a whole number", async () => {
    services.getBrandProduct.mockResolvedValue(product());
    for (const quantity of [0, 101, 1.5, -3, "40 items", "1e2", "", null]) {
      const out = await draftRun({ quantity });
      expect(out.isError, String(quantity)).toBe(true);
      expect(out.proposal).toBeNull();
    }
  });

  it("refuses a product of another brand, or one that is not published", async () => {
    services.getBrandProduct.mockResolvedValue(null);
    expect(await draftRun({ product_id: "tpl_other" })).toMatchObject({
      isError: true,
      proposal: null,
    });
    for (const state of ["draft", "archived"]) {
      services.getBrandProduct.mockResolvedValue(product({ state }));
      const out = await draftRun({});
      expect(out.isError, state).toBe(true);
      expect(out.content).toContain("not published");
    }
    services.getBrandProduct.mockResolvedValue(product({ state: "live-with-changes" }));
    expect((await draftRun({})).isError).toBe(false);
  });

  it("keeps a lot and dates only for a cosmetics product, checked like the Make page", async () => {
    services.getBrandProduct.mockResolvedValue(product({ publishedCategory: "Cosmetics" }));
    const kept = await draftRun({ lot: "VO-12", made_on: "2026-12-08", best_before: "2028-12-08" });
    expect(kept.proposal).toMatchObject({
      facts: { lot: "VO-12", madeOn: "2026-12-08", bestBefore: "2028-12-08" },
      factsLeftOut: false,
    });
    for (const bad of [
      { made_on: "2026-02-30" },
      { lot: "a\u202Eb" },
      { made_on: "2026-12-08", best_before: "2026-12-01" },
    ]) {
      const out = await draftRun(bad);
      expect(out.isError, JSON.stringify(bad)).toBe(true);
      expect(out.proposal).toBeNull();
    }

    services.getBrandProduct.mockResolvedValue(product());
    const left = await draftRun({ lot: "VO-12", made_on: "2026-12-08" });
    expect(left.proposal).toMatchObject({ facts: null, factsLeftOut: true });
    expect(left.content).toContain("left out");
    expect((await draftRun({})).proposal).toMatchObject({ factsLeftOut: false });
  });
});

describe("reading a draft in the browser", () => {
  it("keeps the drafts it knows and drops anything else", async () => {
    const { readProposal } = await import("@/lib/assistant/proposal");
    const make = {
      kind: "make",
      productId: "tpl_1",
      productName: "Visora One",
      quantity: 40,
      facts: null,
      factsLeftOut: false,
    };
    const sale = {
      intent: "reprice",
      item: "69",
      productId: "tpl_1",
      productName: "Visora One",
      price: "449.00",
      currentPrice: "$499.00",
    };
    expect(readProposal(make)).toEqual(make);
    expect(readProposal({ ...make, facts: { lot: "L-1", madeOn: "2026-12-08" } })).not.toBeNull();
    expect(readProposal(sale)).toEqual(sale);
    expect(readProposal({ ...sale, intent: "delist", price: null })).not.toBeNull();
    for (const bad of [
      null,
      "x",
      { ...make, quantity: 0 },
      { ...make, quantity: 101 },
      { ...make, quantity: "40" },
      { ...make, productName: "" },
      { ...make, facts: { madeOn: 20261208 } },
      { ...make, factsLeftOut: "no" },
      { ...sale, intent: "mint" },
      { ...sale, item: 69 },
      { ...sale, price: 449 },
    ]) {
      expect(readProposal(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});
