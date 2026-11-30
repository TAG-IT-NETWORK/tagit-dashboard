import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Reporting an item from the brand app: who may, what must be on the form,
 * and that nothing reaches tagit-services when the answer is no.
 */

const services = vi.hoisted(() => ({
  getBrandProduct: vi.fn(),
  reportBrandItem: vi.fn(),
}));
const request = vi.hoisted(() => ({ loadBrand: vi.fn() }));

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/brand-services", () => services);
vi.mock("@/lib/brand-request", () => request);
// redirect() ends the action by throwing, as it does in Next.
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

const { reportItem } = await import("@/app/(brand)/products/report-actions");

const START = { problem: null, reason: "", note: "", at: 0 };

const signedIn = (role: "viewer" | "operator" | "admin" | null, brandId = "acme") =>
  request.loadBrand.mockResolvedValue({
    session: { email: "boss@acme.test", role, brandId },
    profile: { name: "Acme", nameKnown: true, logoUrl: null },
  });

const form = (over: Record<string, string | null> = {}) => {
  const data = new FormData();
  const all: Record<string, string | null> = {
    productId: "tpl_1",
    item: "1048",
    reason: "stolen",
    note: "  Taken from the Miami store.  ",
    understood: "yes",
    ...over,
  };
  for (const [key, value] of Object.entries(all)) if (value !== null) data.append(key, value);
  return data;
};
const outcome = async (run: Promise<unknown>) => {
  try {
    return await run;
  } catch (err) {
    return (err as Error).message;
  }
};
const run = (data: FormData) => outcome(reportItem(START, data));

beforeEach(() => {
  vi.clearAllMocks();
  services.getBrandProduct.mockResolvedValue({ id: "tpl_1", values: { name: "Night Cream" } });
  services.reportBrandItem.mockResolvedValue({
    kind: "done",
    takenOffSale: false,
    stillOnSale: false,
  });
  signedIn("admin");
});

describe("who may report an item", () => {
  it("sends someone who is not signed in to sign in, and reports nothing", async () => {
    request.loadBrand.mockResolvedValue(null);
    expect(await run(form())).toMatch(/^REDIRECT \/signin/);
    expect(services.reportBrandItem).not.toHaveBeenCalled();
  });

  it.each([["operator"], ["viewer"], [null]] as const)(
    "refuses the role %s, and nothing is sent",
    async (role) => {
      signedIn(role);
      const state = await run(form());
      expect(state).toMatchObject({ problem: "Only a Manager of your brand can report an item." });
      expect(services.reportBrandItem).not.toHaveBeenCalled();
      expect(services.getBrandProduct).not.toHaveBeenCalled();
    },
  );

  it("lets a Manager report: one item, the reason, the trimmed note, for the session's own brand", async () => {
    expect(await run(form())).toBe("REDIRECT /products/tpl_1/items?done=reported");
    expect(services.reportBrandItem).toHaveBeenCalledTimes(1);
    const [session, item, reason, note] = services.reportBrandItem.mock.calls[0]!;
    expect(session).toMatchObject({ email: "boss@acme.test", brandId: "acme", role: "admin" });
    expect([item, reason, note]).toEqual(["1048", "stolen", "Taken from the Miami store."]);
  });
});

describe("what the form must carry", () => {
  it("refuses without the tick that says the brand cannot undo it", async () => {
    for (const understood of [null, "", "no", "on", "true", "YES"]) {
      const state = await run(form({ understood }));
      expect(state, String(understood)).toMatchObject({
        problem: "Tick the box to confirm. A report cannot be undone from here.",
      });
    }
    expect(services.reportBrandItem).not.toHaveBeenCalled();
  });

  it("refuses a reason that is not one of the four", async () => {
    for (const reason of [null, "", "recalled", "Stolen", "lost "]) {
      expect(await run(form({ reason })), String(reason)).toMatchObject({
        problem: "Choose what happened to the item.",
      });
    }
    expect(services.reportBrandItem).not.toHaveBeenCalled();
  });

  it("refuses a note that is too long or not plain text, and does not cut or clean it", async () => {
    for (const note of ["x".repeat(201), "two\nlines", `tab\there`]) {
      expect(await run(form({ note })), JSON.stringify(note).slice(0, 20)).toMatchObject({
        problem: "Keep the note to 200 characters on one line, in plain text.",
      });
    }
    expect(services.reportBrandItem).not.toHaveBeenCalled();
  });

  it("takes no note at all", async () => {
    expect(await run(form({ note: null }))).toBe("REDIRECT /products/tpl_1/items?done=reported");
    expect(services.reportBrandItem.mock.calls[0]![3]).toBe("");
  });

  it("refuses anything that is not an item number", async () => {
    for (const item of [null, "", "abc", "1,2", "7/../8", "-1", "1e3", "9".repeat(31)]) {
      const state = await run(form({ item }));
      expect(state, String(item)).toMatchObject({
        problem: "That could not be done. Refresh the page and try again.",
      });
    }
    expect(services.reportBrandItem).not.toHaveBeenCalled();
  });

  it("refuses a product that is not the brand's, before anything is sent", async () => {
    services.getBrandProduct.mockResolvedValue(null);
    expect(await run(form())).toMatchObject({ problem: "This product could not be found." });
    expect(await run(form({ productId: "../x" }))).toMatchObject({
      problem: "This product could not be found.",
    });
    expect(services.reportBrandItem).not.toHaveBeenCalled();
  });
});

describe("what comes back", () => {
  it("says where it ended, in one of four fixed words, and keeps the place in the list", async () => {
    services.reportBrandItem.mockResolvedValue({
      kind: "done",
      takenOffSale: true,
      stillOnSale: false,
    });
    expect(await run(form())).toBe("REDIRECT /products/tpl_1/items?done=reported-off-sale");
    services.reportBrandItem.mockResolvedValue({
      kind: "done",
      takenOffSale: false,
      stillOnSale: true,
    });
    expect(await run(form())).toBe("REDIRECT /products/tpl_1/items?done=reported-still-on-sale");
    services.reportBrandItem.mockResolvedValue({ kind: "already" });
    expect(await run(form())).toBe("REDIRECT /products/tpl_1/items?done=reported-already");
    services.reportBrandItem.mockResolvedValue({
      kind: "done",
      takenOffSale: false,
      stillOnSale: false,
    });
    expect(await run(form({ after: "1048" }))).toBe(
      "REDIRECT /products/tpl_1/items?after=1048&done=reported",
    );
    // a place in the list that is not a number is dropped, not passed on
    expect(await run(form({ after: "x&done=evil" }))).toBe(
      "REDIRECT /products/tpl_1/items?done=reported",
    );
  });

  it.each([
    ["with-customer", /customer has this item/],
    ["not-tagged", /no tag attached/],
    ["retired", /retired/],
    ["changed", /changed while it was being reported/],
    ["limit", /24 hours/],
    ["off", /switched off/],
    ["not-manager", /Only a Manager/],
    ["not-set-up", /not fully set up/],
    ["gone", /could not be found/],
    ["failed", /could not be done just now/],
    ["unknown", /could not confirm whether this item was reported/],
  ])("turns the refusal %s into a sentence and stays on the page", async (kind, words) => {
    services.reportBrandItem.mockResolvedValue({ kind });
    const state = (await run(form())) as { problem: string };
    expect(state.problem).toMatch(words);
  });

  it("hands back the reason and the note that were on the form, and never the tick", async () => {
    services.reportBrandItem.mockResolvedValue({ kind: "with-customer" });
    const state = (await run(form())) as Record<string, unknown>;
    expect(state).toMatchObject({ reason: "stolen", note: "  Taken from the Miami store.  " });
    expect(Object.keys(state).sort()).toEqual(["at", "note", "problem", "reason"]);
    expect(typeof state.at).toBe("number");
    expect(state.at).toBeGreaterThan(0);
    // a reason that was not one of the four is not handed back as if it were
    expect(await run(form({ reason: "recalled" }))).toMatchObject({ reason: "" });
    // a very long note is handed back to be fixed, but not without end
    const long = (await run(form({ note: "y".repeat(5000) }))) as { note: string };
    expect(long.note).toHaveLength(500);
  });
});
