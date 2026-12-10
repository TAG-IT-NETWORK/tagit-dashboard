import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Confirming a change Ask TAG IT drafted: the same checks as the Items page,
 * and nothing reaches tagit-services when the answer is no.
 */

const services = vi.hoisted(() => ({
  getBrandProduct: vi.fn(),
  setBrandItemSale: vi.fn(),
  createBrandRun: vi.fn(),
  getBrandRun: vi.fn(),
  startBrandRun: vi.fn(),
}));
const request = vi.hoisted(() => ({ loadBrand: vi.fn() }));
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
const preference = vi.hoisted(() => ({ confirmPreferred: vi.fn() }));

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/brand-services", () => services);
vi.mock("@/lib/brand-request", () => request);
vi.mock("next/cache", () => cache);
vi.mock("@/lib/assistant/preference", () => preference);

const { confirmSaleProposal, setUpMakeProposal, startMadeRun } =
  await import("@/app/(brand)/products/assistant-actions");

const signedIn = (role: "viewer" | "operator" | "admin" | null, brandId = "visora") => {
  const session = { email: "boss@visora.test", role, brandId };
  request.loadBrand.mockResolvedValue({
    session,
    profile: { name: "Visora", nameKnown: true, logoUrl: null },
  });
  return session;
};

const draft = (over: Record<string, unknown> = {}) => ({
  intent: "reprice",
  item: "69",
  productId: "tpl_1",
  productName: "Visora One",
  price: "449.00",
  currentPrice: "$499.00",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ASSISTANT_CONFIRM", "on");
  preference.confirmPreferred.mockResolvedValue(true);
  services.getBrandProduct.mockResolvedValue({ id: "tpl_1", values: { name: "Visora One" } });
  services.setBrandItemSale.mockResolvedValue({ kind: "done" });
  signedIn("admin");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the switch", () => {
  it.each([[""], ["off"], ["true"]])(
    "refuses every draft while ASSISTANT_CONFIRM is %j",
    async (value) => {
      vi.stubEnv("ASSISTANT_CONFIRM", value);
      const out = await confirmSaleProposal(draft());
      expect(out.ok).toBe(false);
      expect(out.message).toMatch(/Items page/);
      expect(services.getBrandProduct).not.toHaveBeenCalled();
      expect(services.setBrandItemSale).not.toHaveBeenCalled();
    },
  );
});

describe("the Manager's own switch", () => {
  it("refuses while it is off, and sends nothing", async () => {
    preference.confirmPreferred.mockResolvedValue(false);
    const out = await confirmSaleProposal(draft());
    expect(out.ok).toBe(false);
    expect(out.message).toMatch(/Settings/);
    expect(services.setBrandItemSale).not.toHaveBeenCalled();
  });
});

describe("who may confirm", () => {
  it("refuses someone who is not signed in, and sends nothing", async () => {
    request.loadBrand.mockResolvedValue(null);
    expect(await confirmSaleProposal(draft())).toMatchObject({ ok: false });
    expect(services.setBrandItemSale).not.toHaveBeenCalled();
  });

  it.each([["operator"], ["viewer"], [null]] as const)("refuses the role %s", async (role) => {
    signedIn(role);
    expect(await confirmSaleProposal(draft())).toEqual({
      ok: false,
      message: "Only a Manager of your brand can change what is on sale.",
    });
    expect(services.getBrandProduct).not.toHaveBeenCalled();
    expect(services.setBrandItemSale).not.toHaveBeenCalled();
  });
});

describe("what a draft must hold", () => {
  it("refuses a draft that was tampered with, and sends nothing", async () => {
    const bad: unknown[] = [
      null,
      "reprice 69",
      draft({ intent: "transfer" }),
      draft({ item: "69; DROP" }),
      draft({ item: 69 }),
      draft({ productId: "../admin" }),
      draft({ price: "0.00" }),
      draft({ price: "-5" }),
      draft({ price: "1e9" }),
      draft({ price: undefined }),
    ];
    for (const raw of bad) {
      const out = await confirmSaleProposal(raw);
      expect(out.ok, JSON.stringify(raw)).toBe(false);
    }
    expect(services.setBrandItemSale).not.toHaveBeenCalled();
  });

  it("refuses a product that is not the session brand's", async () => {
    services.getBrandProduct.mockResolvedValue(null);
    expect(await confirmSaleProposal(draft())).toEqual({
      ok: false,
      message: "This product could not be found.",
    });
    expect(services.setBrandItemSale).not.toHaveBeenCalled();
  });
});

describe("a confirmed change", () => {
  it("is made for the session's brand, with the checked values only", async () => {
    const session = signedIn("admin");
    const out = await confirmSaleProposal(draft({ brandId: "halvern", extra: "ignored" }));
    expect(out).toEqual({ ok: true, message: "Item 69 is now on sale at $449.00." });
    expect(services.getBrandProduct).toHaveBeenCalledWith(session, "tpl_1");
    expect(services.setBrandItemSale).toHaveBeenCalledWith(session, "69", "reprice", "449.00");
    expect(cache.revalidatePath).toHaveBeenCalledWith("/products/tpl_1/items");
  });

  it("takes an item off sale without a price", async () => {
    const out = await confirmSaleProposal(draft({ intent: "delist", price: "anything" }));
    expect(out).toEqual({ ok: true, message: "Item 69 is off sale." });
    expect(services.setBrandItemSale).toHaveBeenCalledWith(expect.anything(), "69", "delist", null);
  });

  it("says plainly when the change could not be made", async () => {
    services.setBrandItemSale.mockResolvedValue({ kind: "not-ours" });
    const out = await confirmSaleProposal(draft());
    expect(out.ok).toBe(false);
    expect(out.message).toMatch(/no longer your brand's to sell/);
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("a drafted run of new items: press 1 sets it up, press 2 starts it", () => {
  const run = (over: Record<string, unknown> = {}) => ({
    kind: "make",
    productId: "tpl_1",
    productName: "Visora One",
    quantity: 40,
    facts: null,
    factsLeftOut: false,
    ...over,
  });
  const product = (over: Record<string, unknown> = {}) => ({
    id: "tpl_1",
    values: { name: "Visora One" },
    state: "live",
    publishedCategory: "Eyewear",
    ...over,
  });
  const madeRun = (over: Record<string, unknown> = {}) => ({
    id: "bat_01ABC",
    size: 40,
    state: "waiting",
    made: 0,
    facts: null,
    ...over,
  });
  const writes = () => [services.createBrandRun, services.startBrandRun];

  beforeEach(() => {
    services.getBrandProduct.mockResolvedValue(product());
    services.createBrandRun.mockResolvedValue("bat_01ABC");
    services.getBrandRun.mockResolvedValue(madeRun());
    services.startBrandRun.mockResolvedValue({ kind: "started" });
  });

  it("sets a run up for the session's brand and makes nothing", async () => {
    const result = await setUpMakeProposal(run());
    expect(result).toMatchObject({ ok: true, runId: "bat_01ABC" });
    expect(result.message).toContain("Nothing is made until you start it");
    expect(services.getBrandProduct).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: "visora" }),
      "tpl_1",
    );
    expect(services.createBrandRun).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: "visora" }),
      "tpl_1",
      40,
      null,
    );
    expect(services.startBrandRun).not.toHaveBeenCalled();
  });

  it("starts the run it set up, under this product only", async () => {
    const result = await startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" });
    expect(result).toEqual({
      ok: true,
      message: "Making 40 items now. It can take a few minutes.",
    });
    expect(services.getBrandRun).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: "visora" }),
      "tpl_1",
      "bat_01ABC",
    );
    expect(services.startBrandRun).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: "visora" }),
      "bat_01ABC",
    );
  });

  it("refuses both presses without the session, TAG IT's switch, a Manager or their own switch", async () => {
    const cases: Array<[string, () => void]> = [
      ["no session", () => request.loadBrand.mockResolvedValue(null)],
      ["switch off", () => vi.stubEnv("ASSISTANT_CONFIRM", "")],
      ["editor", () => signedIn("operator")],
      ["viewer", () => signedIn("viewer")],
      ["own switch off", () => preference.confirmPreferred.mockResolvedValue(false)],
    ];
    for (const [label, arrange] of cases) {
      signedIn("admin");
      vi.stubEnv("ASSISTANT_CONFIRM", "on");
      preference.confirmPreferred.mockResolvedValue(true);
      arrange();
      expect((await setUpMakeProposal(run())).ok, label).toBe(false);
      expect((await startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" })).ok, label).toBe(
        false,
      );
    }
    for (const write of writes()) expect(write).not.toHaveBeenCalled();
  });

  it("trusts nothing the browser sent back", async () => {
    for (const bad of [
      null,
      "tpl_1",
      run({ quantity: 0 }),
      run({ quantity: 101 }),
      run({ quantity: 1.5 }),
      run({ quantity: "40" }),
      run({ productId: "../tpl_1" }),
    ]) {
      expect((await setUpMakeProposal(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    for (const bad of [
      { productId: "tpl_1", runId: "bat_../x" },
      { productId: "tpl_1" },
      { productId: "nope!", runId: "bat_01ABC" },
    ]) {
      expect((await startMadeRun(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    for (const write of writes()) expect(write).not.toHaveBeenCalled();
  });

  it("refuses a product of another brand or not published, and a run filed elsewhere", async () => {
    services.getBrandProduct.mockResolvedValue(null);
    expect((await setUpMakeProposal(run())).ok).toBe(false);
    expect((await startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" })).ok).toBe(false);
    services.getBrandProduct.mockResolvedValue(product({ state: "draft" }));
    expect((await setUpMakeProposal(run())).message).toContain("published");
    services.getBrandProduct.mockResolvedValue(product());
    services.getBrandRun.mockResolvedValue(null);
    expect((await startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" })).message).toBe(
      "This run could not be found.",
    );
    for (const write of writes()) expect(write).not.toHaveBeenCalled();
  });

  it("passes a lot and dates only for a product that keeps them, checked again", async () => {
    const facts = { lot: "L-12", madeOn: "2026-12-08", bestBefore: "2028-12-08" };
    // The card shows a lot and dates this product does not keep (its category
    // changed after the draft): refused, not set up without them.
    expect(await setUpMakeProposal(run({ facts }))).toMatchObject({ ok: false });
    expect(services.createBrandRun).not.toHaveBeenCalled();
    await setUpMakeProposal(run({ facts: { lot: "  " } }));
    expect(services.createBrandRun).toHaveBeenLastCalledWith(expect.anything(), "tpl_1", 40, null);

    services.getBrandProduct.mockResolvedValue(product({ publishedCategory: "Cosmetics" }));
    await setUpMakeProposal(run({ facts: { ...facts, extra: "ignored" } }));
    expect(services.createBrandRun).toHaveBeenLastCalledWith(expect.anything(), "tpl_1", 40, facts);

    services.createBrandRun.mockClear();
    expect((await setUpMakeProposal(run({ facts: { madeOn: "2026-13-01" } }))).ok).toBe(false);
    expect(services.createBrandRun).not.toHaveBeenCalled();
  });

  it("starts only a waiting or failed run, so a second press makes nothing more", async () => {
    for (const state of ["making", "made"]) {
      services.getBrandRun.mockResolvedValue(madeRun({ state }));
      expect((await startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" })).ok, state).toBe(true);
    }
    expect(services.startBrandRun).not.toHaveBeenCalled();
    services.getBrandRun.mockResolvedValue(madeRun({ state: "failed" }));
    await startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" });
    expect(services.startBrandRun).toHaveBeenCalledTimes(1);
  });

  it("says where to start a run that is set up when the switch went off in between", async () => {
    preference.confirmPreferred.mockResolvedValue(false);
    const result = await startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("already set up and waiting");
    vi.stubEnv("ASSISTANT_CONFIRM", "");
    preference.confirmPreferred.mockResolvedValue(true);
    expect((await startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" })).message).toContain(
      "already set up and waiting",
    );
    expect((await setUpMakeProposal(run())).message).not.toContain("already set up");
    expect(services.startBrandRun).not.toHaveBeenCalled();
  });

  it("says plainly when the run cannot start, and that nothing was made", async () => {
    services.startBrandRun.mockResolvedValue({ kind: "limit", limit: 200, remaining: 0 });
    const result = await startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Nothing was made");
    // A lost set-up answer may still have filed a waiting run: check first.
    services.createBrandRun.mockResolvedValue(null);
    const setUp = await setUpMakeProposal(run());
    expect(setUp.message).toContain("Nothing was made");
    expect(setUp.message).toContain("could not confirm");
    expect(setUp.message).toContain("Check the runs");
  });

  it("never says nothing was made when the start answer is lost, and reads the run again", async () => {
    const start = () => startMadeRun({ productId: "tpl_1", runId: "bat_01ABC" });
    services.startBrandRun.mockResolvedValue({ kind: "failed" });

    // Read again, it is still waiting, failed or gone: it is unclear.
    for (const again of [madeRun(), madeRun({ state: "failed" }), null]) {
      services.getBrandRun.mockReset();
      services.getBrandRun.mockResolvedValueOnce(madeRun()).mockResolvedValueOnce(again);
      const result = await start();
      expect(result.ok, JSON.stringify(again)).toBe(false);
      expect(result.message).toContain("could not confirm that it started");
      expect(result.message).not.toContain("Nothing was made");
      expect(services.getBrandRun).toHaveBeenCalledTimes(2);
      expect(services.getBrandRun).toHaveBeenLastCalledWith(
        expect.objectContaining({ brandId: "visora" }),
        "tpl_1",
        "bat_01ABC",
      );
    }

    // Read again, it shows that it did start.
    services.getBrandRun.mockReset();
    services.getBrandRun
      .mockResolvedValueOnce(madeRun())
      .mockResolvedValueOnce(madeRun({ state: "making" }));
    expect(await start()).toMatchObject({
      ok: true,
      message: expect.stringContaining("Making 40"),
    });
    services.getBrandRun.mockReset();
    services.getBrandRun
      .mockResolvedValueOnce(madeRun())
      .mockResolvedValueOnce(madeRun({ state: "made" }));
    expect(await start()).toMatchObject({
      ok: true,
      message: expect.stringContaining("already made"),
    });
    expect(cache.revalidatePath).toHaveBeenCalled();
  });
});
