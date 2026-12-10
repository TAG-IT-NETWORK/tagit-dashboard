import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import BrandsPage from "../page";

/**
 * TAP-T16: the Brands page when something goes wrong. A list that could not
 * be loaded is not an empty list, a request that never left frees the
 * buttons, and a card never keeps text that is older than its record.
 */

const AURORA = {
  id: "aurora",
  name: "Aurora",
  logoUrl: null,
  treasuryWallet: null,
  defaultMintRecipient: null,
};
const WALLET = "0x52908400098527886E0F7030069857D2E4169EE7";

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response> | "reject";
function serve(handler: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const answer = handler(String(input), init);
    if (answer === "reject") throw new TypeError("Failed to fetch");
    return answer;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const base =
  (over: Partial<Record<"brands" | "free" | "acting", Response | "reject">> = {}) =>
  (url: string) => {
    if (url === "/api/brand-proxy") return over.brands ?? json({ ok: true, businesses: [AURORA] });
    if (url === "/api/brand-proxy/unassigned") {
      return (
        over.free ??
        json({
          ok: true,
          templates: [{ id: "tpl_FREE", name: "Day Cream", sku: null, status: "published" }],
        })
      );
    }
    return over.acting ?? json({ ok: true, acting: null });
  };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("/brands when a list cannot be loaded", () => {
  it.each([
    ["answers an error", () => json({ ok: false, error: "UPSTREAM_FAILED" }, 502)],
    ["cannot be reached", () => "reject" as const],
    ["answers something that is not a list", () => json({ ok: true })],
  ])(
    "says the no-brand products could not be loaded when that request %s",
    async (_label, free) => {
      serve(
        (url, init) => (url === "/api/brand-proxy/unassigned" ? free() : base()(url)) as Response,
      );
      render(<BrandsPage />);
      const card = (await screen.findByText("Give products that have no brand")).closest(
        "[data-brand]",
      ) as HTMLElement;
      expect(within(card).getByRole("alert").textContent).toContain(
        "Could not load the products that have no brand",
      );
      // Never the sentence that means "there are none".
      expect(screen.queryByText("Every product already has a brand.")).toBeNull();
    },
  );

  it("says 'every product has a brand' only for a real empty list", async () => {
    serve(base({ free: json({ ok: true, templates: [] }) }));
    render(<BrandsPage />);
    await screen.findByText("Every product already has a brand.");
  });

  it("says the brands could not be reached, in a sentence, when the request never left", async () => {
    serve(() => "reject");
    render(<BrandsPage />);
    const alert = await screen.findByText(
      /Could not reach the brand service\. Check your connection/,
    );
    expect(alert.getAttribute("role")).toBe("alert");
  });
});

describe("/brands when a request never comes back", () => {
  it("frees the buttons and says so, for create, save and the switch", async () => {
    let offline = false;
    serve((url, init) => (offline && init?.method ? "reject" : (base()(url) as Response)));
    render(<BrandsPage />);
    await screen.findByText("Give products that have no brand");
    offline = true;

    fireEvent.change(screen.getAllByLabelText("Brand name")[0]!, { target: { value: "Nova" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText(/Check your connection and try again/);
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );

    const act = screen.getByRole("button", { name: "Create for this brand" }) as HTMLButtonElement;
    fireEvent.click(act);
    await waitFor(() => expect(act.disabled).toBe(false));

    fireEvent.change(screen.getByLabelText("Wallet that receives the brand's sales"), {
      target: { value: WALLET },
    });
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    fireEvent.click(save);
    await waitFor(() => expect(save.disabled).toBe(false));
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });
});

describe("/brands: a card never keeps text older than its record", () => {
  it("starts again from the record when the record changed", async () => {
    let record = { ...AURORA };
    serve((url) =>
      url === "/api/brand-proxy"
        ? json({ ok: true, businesses: [record] })
        : (base()(url) as Response),
    );
    render(<BrandsPage />);
    const field = () =>
      screen.getByLabelText("Wallet that receives the brand's sales") as HTMLInputElement;
    await screen.findByText("Give products that have no brand");

    // Half-typed here; meanwhile the record is changed elsewhere.
    fireEvent.change(field(), { target: { value: "0x1111" } });
    record = { ...AURORA, name: "Aurora Renamed", treasuryWallet: WALLET };
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    await waitFor(() => expect(field().value).toBe(WALLET));
    expect((screen.getAllByLabelText("Brand name")[1] as HTMLInputElement).value).toBe(
      "Aurora Renamed",
    );
    // Nothing differs from the record now, so there is nothing to save over it.
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps what is typed when a refresh brings the same record", async () => {
    serve(base());
    render(<BrandsPage />);
    const field = () =>
      screen.getByLabelText("Wallet that receives the brand's sales") as HTMLInputElement;
    await screen.findByText("Give products that have no brand");
    fireEvent.change(field(), { target: { value: "0x1111" } });
    const fetchMock = vi.mocked(fetch);
    const before = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    // Brands, no-brand products, the acting choice, and for the set-up
    // checklists (ADMIN-UX-1) the team roster and the product list.
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(before + 5));
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Refresh" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    expect(field().value).toBe("0x1111");
  });
});

describe("/brands: Save waits for a logo upload", () => {
  it("holds Save and the brand switch while the upload runs, then sends the new logo", async () => {
    const SM = "https://media.tagit.network/i/abc/sm.webp";
    let finish: (r: Response) => void = () => undefined;
    const sent: unknown[] = [];
    serve((url, init) => {
      if (url === "/api/media-proxy") return new Promise<Response>((resolve) => (finish = resolve));
      if (url === "/api/brand-proxy/aurora") {
        sent.push(JSON.parse(String(init?.body)));
        return json({ ok: true, business: { ...AURORA, name: "Aurora Skin", logoUrl: SM } });
      }
      return base()(url);
    });
    render(<BrandsPage />);
    const card = (await screen.findByText("aurora")).closest("[data-brand]") as HTMLElement;

    // Another field is already changed, so Save is on.
    fireEvent.change(within(card).getByLabelText("Brand name"), {
      target: { value: "Aurora Skin" },
    });
    const save = within(card).getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);

    const file = new File(["x"], "logo.png", { type: "image/png" });
    fireEvent.change(within(card).getByLabelText("Choose a logo image for Aurora"), {
      target: { files: [file] },
    });
    await waitFor(() => expect(save.disabled).toBe(true));
    expect(
      (within(card).getByRole("button", { name: "Create for this brand" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(save);
    expect(sent).toEqual([]);

    finish(json({ ok: true, media: [{ urls: { sm: SM } }] }, 201));
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ name: "Aurora Skin", logoUrl: SM });
  });
});

describe("/brands: the set-up checklist (ADMIN-UX-1)", () => {
  const VISORA = { ...AURORA, id: "visora", name: "Visora" };
  const roster = (users: { email: string; businessId: string | null }[]) =>
    json({ ok: true, users });
  const products = (list: unknown[]) => json({ ok: true, templates: list });
  const withExtras =
    (extras: { team?: Response; catalog?: Response; acting?: string | null }) => (url: string) => {
      if (url === "/api/team-proxy") return extras.team ?? roster([]);
      if (url === "/api/catalog-proxy/templates") return extras.catalog ?? products([]);
      if (url === "/api/brand-proxy/acting")
        return json({ ok: true, acting: extras.acting ?? null });
      return base()(url);
    };

  it("a brand with no wallets is told to start with the wallets, and the button goes there", async () => {
    serve(withExtras({}));
    render(<BrandsPage />);
    const next = await screen.findByRole("region", { name: "Next for Aurora: both wallets" });
    fireEvent.click(within(next).getByRole("button", { name: "Fill in the wallets" }));
    expect(document.activeElement?.id).toBe("brand-aurora-treasury");
  });

  it("with wallets and links saved, the next step is the brand's first team member", async () => {
    serve((url) => {
      if (url === "/api/brand-proxy") {
        return json({
          ok: true,
          businesses: [
            {
              ...AURORA,
              treasuryWallet: WALLET,
              defaultMintRecipient: WALLET,
              linkDomains: ["aurora.example"],
              returnUrl: "https://aurora.example/returns",
            },
          ],
        });
      }
      return withExtras({ team: roster([{ email: "staff@example", businessId: null }]) })(url);
    });
    render(<BrandsPage />);
    const next = await screen.findByRole("region", {
      name: "Next for Aurora: a team member for the brand",
    });
    expect(
      within(next).getByRole("link", { name: "Open the Team page" }).getAttribute("href"),
    ).toBe("/team");
  });

  it("a roster that cannot be read is 'not known', never 'to do'", async () => {
    serve(withExtras({ team: json({ ok: false, error: "UPSTREAM_FAILED" }, 502) }));
    render(<BrandsPage />);
    await screen.findByRole("region", { name: "Next for Aurora: both wallets" });
    const row = document.querySelector('[data-brand="aurora"] [data-check="team"]');
    expect(row?.getAttribute("data-check-state")).toBe("unknown");
  });

  it("while creating for another brand, this brand's products are 'not known'", async () => {
    serve((url) => {
      if (url === "/api/brand-proxy") return json({ ok: true, businesses: [AURORA, VISORA] });
      return withExtras({
        acting: "visora",
        catalog: products([
          {
            id: "tpl_V",
            name: "Visora One",
            businessId: "visora",
            status: "published",
            version: 1,
          },
        ]),
      })(url);
    });
    render(<BrandsPage />);
    await screen.findByRole("region", { name: "Next for Aurora: both wallets" });
    const state = (brand: string, key: string) =>
      document
        .querySelector(`[data-brand="${brand}"] [data-check="${key}"]`)
        ?.getAttribute("data-check-state");
    expect(state("aurora", "product")).toBe("unknown");
    expect(state("visora", "product")).toBe("done");
  });

  it("after Add, says the checklist is on the new brand's card", async () => {
    let added = false;
    serve((url, init) => {
      if (url === "/api/brand-proxy" && init?.method === "POST") {
        added = true;
        return json({ ok: true }, 201);
      }
      if (url === "/api/brand-proxy") {
        return json({ ok: true, businesses: added ? [AURORA, VISORA] : [AURORA] });
      }
      return withExtras({})(url);
    });
    render(<BrandsPage />);
    await screen.findByRole("region", { name: "Next for Aurora: both wallets" });
    fireEvent.change(document.getElementById("brand-name") as HTMLInputElement, {
      target: { value: "Visora" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("Visora was added. Its set-up checklist is on its card below.");
    await screen.findByRole("region", { name: "Next for Visora: both wallets" });
  });
});
