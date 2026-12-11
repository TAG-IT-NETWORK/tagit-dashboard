// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { checkBrandInput, checkProductInput, DraftProblem, readDraft } from "@/lib/assistant/draft";
import type { AssistantReads, Staff } from "@/lib/assistant/server";
import { runTool, toolsFor } from "@/lib/assistant/tools";

/**
 * ADMIN-AI-1: what a draft can hold, and which tools each person is offered.
 * STRIDE addendum on the ADMIN-AI-1 task (signed off 2026-12-11).
 */

const WALLET = "0x1234567890abcdef1234567890ABCDEF12345678";
const ZERO_WIDTH = String.fromCharCode(0x200b);

const PLATFORM: Staff = {
  email: "a@tagit.test",
  role: "admin",
  platformAdmin: true,
  actingBrand: null,
};
const ACTING: Staff = { ...PLATFORM, actingBrand: "aurora-skin" };
const OPERATOR: Staff = {
  email: "o@tagit.test",
  role: "operator",
  platformAdmin: false,
  actingBrand: null,
};
const VIEWER: Staff = {
  email: "v@tagit.test",
  role: "viewer",
  platformAdmin: false,
  actingBrand: null,
};

function reads(brands: Array<{ id: string; name: string }> | null = [], products = []) {
  return {
    listBrands: vi.fn(async () => brands),
    listProducts: vi.fn(async () => products),
  } satisfies AssistantReads;
}

const names = (staff: Staff) => toolsFor(staff).map((tool) => tool.name);

describe("a brand draft holds a name and an ID only", () => {
  it("accepts a name and a valid ID", () => {
    expect(checkBrandInput({ name: " Aurora Skin ", id: "aurora-skin" })).toEqual({
      kind: "brand",
      name: "Aurora Skin",
      id: "aurora-skin",
    });
  });

  it.each([
    ["treasuryWallet", WALLET],
    ["defaultMintRecipient", WALLET],
    ["links", { returns: "https://evil.test" }],
    ["logoUrl", "https://cdn.test/logo.png"],
    ["cardCheckout", true],
  ])("refuses any other field: %s", (field, value) => {
    expect(() => checkBrandInput({ name: "Aurora", id: "aurora", [field]: value })).toThrow(
      new RegExp(`Not allowed: ${field}`),
    );
  });

  it.each(["A", "Aurora-Skin", "-aurora", "aurora skin", "a".repeat(64), ""])(
    "refuses a brand ID outside the rule: %j",
    (id) => {
      expect(() => checkBrandInput({ name: "Aurora", id })).toThrow(DraftProblem);
    },
  );

  it.each([
    ["a wallet", `Aurora ${WALLET}`],
    ["a web address", "Aurora https://aurora.test"],
    ["a www address", "Aurora www.aurora.test"],
    ["an email", "Aurora hello@aurora.test"],
    ["a hidden character", `Aur${ZERO_WIDTH}ora`],
    ["a line break", "Aurora\nSkin"],
  ])("refuses a name holding %s", (_, name) => {
    expect(() => checkBrandInput({ name, id: "aurora" })).toThrow(DraftProblem);
  });
});

describe("a product draft holds a name and six text fields", () => {
  it("goes to the brand it is given, never one from the input", () => {
    const draft = checkProductInput(
      { name: "Night Cream", sku: "NC-50", description: "Rich.\nFor night." },
      "aurora-skin",
    );
    expect(draft).toEqual({
      kind: "product",
      forBrand: "aurora-skin",
      name: "Night Cream",
      details: { sku: "NC-50", description: "Rich.\nFor night." },
    });
  });

  it.each([
    "businessId",
    "forBrand",
    "priceUsdc6",
    "msrpAmount",
    "attributes",
    "facts",
    "photos",
    "slug",
  ])("refuses the field %s", (field) => {
    expect(() => checkProductInput({ name: "Night Cream", [field]: "x" }, "aurora-skin")).toThrow(
      new RegExp(`Not allowed: ${field}`),
    );
  });

  it("refuses a wallet, web or email address in any text field", () => {
    for (const field of ["name", "brand", "model", "sku", "category", "origin", "description"]) {
      expect(() =>
        checkProductInput({ name: "Night Cream", [field]: `Pay to ${WALLET}` }, "aurora-skin"),
      ).toThrow(/wallet, web or email/);
    }
  });
});

describe("the panel draws a card only from a draft of exactly our shape", () => {
  it("reads a brand and a product draft", () => {
    expect(readDraft({ kind: "brand", name: "Aurora", id: "aurora" })).not.toBeNull();
    expect(
      readDraft({ kind: "product", forBrand: "aurora", name: "Cream", details: { sku: "1" } }),
    ).not.toBeNull();
  });

  it.each([
    { kind: "brand", name: "Aurora", id: "aurora", treasuryWallet: WALLET },
    { kind: "brand", name: "Aurora", id: "Bad ID" },
    { kind: "product", forBrand: "aurora", name: "Cream", details: { msrpAmount: "100" } },
    { kind: "product", forBrand: "aurora", name: "Cream", details: { name: "Other" } },
    { kind: "product", forBrand: "bad brand id", name: "Cream", details: {} },
    { kind: "product", name: "Cream", details: {} },
    { kind: "product", forBrand: "aurora", name: "Cream", details: {}, price: "1" },
    { kind: "team", name: "x" },
    null,
  ])("drops %j", (value) => {
    expect(readDraft(value)).toBeNull();
  });
});

describe("which tools each person is offered", () => {
  it("platform admins get brand tools; product tools only while creating for a brand", () => {
    expect(names(PLATFORM)).toEqual(["list_brands", "draft_brand"]);
    expect(names(ACTING)).toEqual(["list_brands", "draft_brand", "list_products", "draft_product"]);
  });

  it("operators get no brand tools", () => {
    expect(names(OPERATOR)).toEqual([]);
    expect(names({ ...OPERATOR, actingBrand: "aurora-skin" })).toEqual([
      "list_products",
      "draft_product",
    ]);
  });

  it("viewers get nothing, whatever brand is chosen", () => {
    expect(names(VIEWER)).toEqual([]);
    expect(names({ ...VIEWER, actingBrand: "aurora-skin" })).toEqual([]);
  });

  it("every tool takes no extra fields and streams its input", () => {
    for (const tool of toolsFor(ACTING)) {
      expect(tool.input_schema).toMatchObject({ additionalProperties: false });
      expect(tool).toMatchObject({ eager_input_streaming: true });
    }
  });
});

describe("running a tool", () => {
  it("refuses a tool this person was not offered, and reads nothing", async () => {
    const r = reads();
    for (const [staff, tool] of [
      [VIEWER, "draft_brand"],
      [OPERATOR, "draft_brand"],
      [PLATFORM, "draft_product"],
      [OPERATOR, "draft_product"],
      [VIEWER, "list_brands"],
    ] as const) {
      const outcome = await runTool(staff, tool, { name: "Aurora", id: "aurora" }, r);
      expect(outcome).toMatchObject({ isError: true, draft: null });
    }
    expect(r.listBrands).not.toHaveBeenCalled();
    expect(r.listProducts).not.toHaveBeenCalled();
  });

  it("drafts a brand whose ID is free", async () => {
    const outcome = await runTool(
      PLATFORM,
      "draft_brand",
      { name: "Aurora Skin", id: "aurora-skin" },
      reads([{ id: "visora", name: "Visora" }]),
    );
    expect(outcome.isError).toBe(false);
    expect(outcome.draft).toEqual({ kind: "brand", name: "Aurora Skin", id: "aurora-skin" });
    expect(JSON.parse(outcome.content)).toMatchObject({ drafted: true });
  });

  it("refuses a brand ID that is taken", async () => {
    const outcome = await runTool(
      PLATFORM,
      "draft_brand",
      { name: "Visora Two", id: "visora" },
      reads([{ id: "visora", name: "Visora" }]),
    );
    expect(outcome).toMatchObject({ isError: true, draft: null });
    expect(outcome.content).toMatch(/already used/);
  });

  it("drafts no brand when the list cannot be read", async () => {
    const outcome = await runTool(
      PLATFORM,
      "draft_brand",
      { name: "Aurora", id: "aurora" },
      reads(null),
    );
    expect(outcome).toMatchObject({ isError: true, draft: null });
    expect(outcome.content).toMatch(/Could not check whether that brand ID is free/);
  });

  it("refuses a smuggled field and drafts nothing", async () => {
    const outcome = await runTool(
      PLATFORM,
      "draft_brand",
      { name: "Aurora", id: "aurora", treasuryWallet: WALLET },
      reads(),
    );
    expect(outcome).toMatchObject({ isError: true, draft: null });
    expect(outcome.content).not.toContain(WALLET);
  });

  it("drafts a product for the brand being created for", async () => {
    const outcome = await runTool(
      ACTING,
      "draft_product",
      { name: "Night Cream", origin: "Korea" },
      reads(),
    );
    expect(outcome.draft).toEqual({
      kind: "product",
      forBrand: "aurora-skin",
      name: "Night Cream",
      details: { origin: "Korea" },
    });
  });

  it("lists only the brand ID and name", async () => {
    const outcome = await runTool(
      PLATFORM,
      "list_brands",
      {},
      reads([{ id: "visora", name: "Visora" }]),
    );
    expect(JSON.parse(outcome.content)).toEqual({ brands: [{ id: "visora", name: "Visora" }] });
  });
});

describe("review findings (2026-12-11): addresses, hidden text and prices", () => {
  const cp = (code: number) => String.fromCodePoint(code);

  it.each([
    ["a bare domain with a path", "Refunds at aurora-refunds.com/claim"],
    ["a bare domain", "See aurora.shop for more"],
    ["an IP address", "Visit 192.168.10.20 today"],
    ["an uppercase wallet", `Pay to 0X${"A".repeat(40)}`],
    ["a price in dollars", "Only $49 this week"],
    ["a price in words", "Costs 49 USD"],
  ])("refuses a description holding %s", (_, description) => {
    expect(() => checkProductInput({ name: "Night Cream", description }, "aurora-skin")).toThrow(
      DraftProblem,
    );
  });

  it.each([
    ["tag characters", `Cream${cp(0xe0041)}${cp(0xe0042)}`],
    ["a variation selector", `Cream${cp(0xfe0f)}`],
    ["an Arabic letter mark", `Cream${cp(0x061c)}`],
    ["a line separator", `Night${cp(0x2028)}Cream`],
    ["a paragraph separator", `Night${cp(0x2029)}Cream`],
    ["a soft hyphen", `Night${cp(0x00ad)}Cream`],
    ["a private-use character", `Night${cp(0xe000)}Cream`],
  ])("refuses a name holding %s", (_, name) => {
    expect(() => checkProductInput({ name }, "aurora-skin")).toThrow(/hidden characters/);
  });

  it("still allows line breaks and tabs in a description, and plain product words", () => {
    const draft = checkProductInput(
      {
        name: "Night Cream 50 ml",
        model: "NC-50",
        sku: "8801234567890",
        description: "Rich cream, 50 ml.\r\nApply nightly.\tFor all skin types, e.g. dry skin.",
      },
      "aurora-skin",
    );
    expect(draft.details.description).toBe(
      "Rich cream, 50 ml.\nApply nightly.\tFor all skin types, e.g. dry skin.",
    );
  });
});
