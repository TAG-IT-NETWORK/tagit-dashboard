import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import BrandsPage from "@/app/brands/page";
import { DraftCard } from "@/components/assistant/assistant-panel";
import { DetailsTab } from "@/components/catalog/details-tab";
import { NewTemplateButton } from "@/components/catalog/new-template-button";
import type { BrandDraft, ProductDraft } from "@/lib/assistant/draft";
import { clearDrafts, offerDraft, takeDraft } from "@/lib/assistant/fill";
import type { TemplateDto } from "@/lib/catalog/template-types";

/**
 * ADMIN-AI-1: a draft fills a form on screen and sends nothing. Staff press
 * the form's own button, which sends exactly what it sends today (J1, J2).
 * A product fills only for the brand it was drafted for (J3).
 */

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: router.push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

const BRAND: BrandDraft = { kind: "brand", name: "Aurora Skin", id: "aurora-skin" };
const PRODUCT: ProductDraft = {
  kind: "product",
  forBrand: "aurora-skin",
  name: "Night Cream 50",
  details: { brand: "Aurora", model: "NC-50", category: "Cosmetics", description: "A rich cream." },
};

type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];

/** fetch that answers by address and remembers every request. */
function serve(routes: Record<string, (method: string) => { status: number; body: unknown }>) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : (input as Request).url;
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const route = routes[url];
    const answer = route ? route(method) : { status: 404, body: { ok: false } };
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "content-type": "application/json" },
    });
  });
}
const writes = () => calls.filter((c) => c.method !== "GET");

function makeTemplate(overrides: Partial<TemplateDto> = {}): TemplateDto {
  return {
    id: "tpl_1",
    slug: "night-cream-50",
    status: "draft",
    version: 0,
    name: "Night Cream 50",
    brand: null,
    model: null,
    sku: "KEEP-SKU",
    category: null,
    origin: null,
    description: null,
    attributes: [{ trait_type: "Size", value: "50 ml" }],
    facts: null,
    priceUsdc6: "49000000",
    msrpAmount: null,
    msrpCurrency: null,
    businessId: "aurora-skin",
    createdBy: "tester",
    createdAt: "2026-12-11T00:00:00.000Z",
    updatedAt: "2026-12-11T00:00:00.000Z",
    ...overrides,
  } as TemplateDto;
}

beforeEach(() => {
  calls = [];
  clearDrafts();
  router.push.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the draft card", () => {
  it("leaves a brand draft for the Add form, goes to Brands and sends nothing", () => {
    serve({});
    render(<DraftCard draft={BRAND} />);
    expect(screen.getByText("aurora-skin")).toHaveAttribute("data-draft-brand-id");
    fireEvent.click(screen.getByRole("button", { name: "Fill the Add a brand form" }));
    expect(router.push).toHaveBeenCalledWith("/brands");
    expect(calls).toEqual([]);
    expect(takeDraft("brand")).toEqual(BRAND);
  });

  it("fills a product only while creating for its brand, checked at the moment of filling", async () => {
    serve({
      "/api/brand-proxy/acting": () => ({ status: 200, body: { ok: true, acting: "aurora-skin" } }),
    });
    render(<DraftCard draft={PRODUCT} />);
    fireEvent.click(screen.getByRole("button", { name: "Fill the New product form" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/catalog"));
    expect(writes()).toEqual([]);
    expect(takeDraft("product-name")).toEqual(PRODUCT);
  });

  it("refuses to fill a product when staff now create for another brand, or for none", async () => {
    for (const acting of ["visora", null]) {
      calls = [];
      serve({ "/api/brand-proxy/acting": () => ({ status: 200, body: { ok: true, acting } }) });
      const { unmount } = render(<DraftCard draft={PRODUCT} />);
      fireEvent.click(screen.getByRole("button", { name: "Fill the New product form" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(/This draft is for aurora-skin/);
      expect(router.push).not.toHaveBeenCalled();
      expect(takeDraft("product-name")).toBeNull();
      expect(writes()).toEqual([]);
      unmount();
      vi.restoreAllMocks();
    }
  });
});

describe("the Add a brand form (J1)", () => {
  const routes = {
    "/api/brand-proxy": (method: string) =>
      method === "POST"
        ? { status: 201, body: { ok: true } }
        : { status: 200, body: { ok: true, businesses: [] } },
    "/api/brand-proxy/unassigned": () => ({ status: 200, body: { ok: true, templates: [] } }),
    "/api/brand-proxy/acting": () => ({ status: 200, body: { ok: true, acting: null } }),
    "/api/team-proxy": () => ({ status: 200, body: { ok: true, users: [] } }),
    "/api/catalog-proxy/templates": () => ({ status: 200, body: { ok: true, templates: [] } }),
  };

  it("is filled from a draft, sends nothing, and Add still sends exactly the ID and name", async () => {
    serve(routes);
    offerDraft("brand", BRAND);
    render(<BrandsPage />);
    const name = screen.getByLabelText("Brand name");
    const id = screen.getByLabelText("Brand ID");
    await waitFor(() => expect(name).toHaveValue("Aurora Skin"));
    expect(id).toHaveValue("aurora-skin");
    expect(screen.getByText(/Filled from Ask TAG IT/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Loading brands…")).not.toBeInTheDocument());
    expect(writes()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      url: "/api/brand-proxy",
      method: "POST",
      body: { id: "aurora-skin", name: "Aurora Skin" },
    });
  });

  it("fills from a draft offered while the page is open", async () => {
    serve(routes);
    render(<BrandsPage />);
    act(() => offerDraft("brand", BRAND));
    await waitFor(() => expect(screen.getByLabelText("Brand ID")).toHaveValue("aurora-skin"));
  });
});

describe("the New product dialog", () => {
  it("creates nothing when staff no longer create for the draft's brand", async () => {
    for (const acting of ["visora", null]) {
      calls = [];
      clearDrafts();
      serve({
        "/api/brand-proxy/acting": () => ({ status: 200, body: { ok: true, acting } }),
        "/api/catalog-proxy/templates": () => ({
          status: 201,
          body: { ok: true, template: { id: "tpl_x" } },
        }),
      });
      offerDraft("product-name", PRODUCT);
      const { unmount } = render(<NewTemplateButton role="admin" />);
      await screen.findByDisplayValue("Night Cream 50");
      fireEvent.click(screen.getByRole("button", { name: "Create draft" }));
      expect(await screen.findByText(/Nothing was created/)).toBeInTheDocument();
      expect(writes()).toEqual([]);
      expect(router.push).not.toHaveBeenCalled();
      unmount();
      vi.restoreAllMocks();
    }
  });

  it("opens with the draft's name; Create sends only the name; the rest waits for the editor", async () => {
    serve({
      "/api/brand-proxy/acting": () => ({ status: 200, body: { ok: true, acting: "aurora-skin" } }),
      "/api/catalog-proxy/templates": () => ({
        status: 201,
        body: { ok: true, template: { id: "tpl_9" } },
      }),
    });
    offerDraft("product-name", PRODUCT);
    render(<NewTemplateButton role="admin" />);
    expect(await screen.findByDisplayValue("Night Cream 50")).toBeInTheDocument();
    expect(screen.getByText(/Filled from Ask TAG IT for aurora-skin/)).toBeInTheDocument();
    expect(calls).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Create draft" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/catalog/tpl_9"));
    expect(writes()).toEqual([
      { url: "/api/catalog-proxy/templates", method: "POST", body: { name: "Night Cream 50" } },
    ]);
    expect(takeDraft("product-details", "tpl_other")).toBeNull();
    expect(takeDraft("product-details", "tpl_9")).toEqual(PRODUCT);
  });

  it("ignores a draft for a viewer", () => {
    offerDraft("product-name", PRODUCT);
    const { container } = render(<NewTemplateButton role="viewer" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the product's Details tab (J2, J3)", () => {
  it("fills the six text fields only, saves nothing, and Save keeps price, photos and attributes", async () => {
    const onSave = vi.fn(async () => null);
    offerDraft("product-details", PRODUCT, "tpl_1");
    render(<DetailsTab template={makeTemplate()} disabled={false} onSave={onSave} />);
    await waitFor(() => expect(screen.getByLabelText("Model")).toHaveValue("NC-50"));
    expect(screen.getByLabelText("Brand")).toHaveValue("Aurora");
    expect(screen.getByLabelText("SKU")).toHaveValue("KEEP-SKU");
    expect(
      screen.getByText(/Filled from Ask TAG IT: Brand, Model, Category, Description/),
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const patch = (onSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(patch).toMatchObject({
      name: "Night Cream 50",
      brand: "Aurora",
      model: "NC-50",
      sku: "KEEP-SKU",
      category: "Cosmetics",
      description: "A rich cream.",
      attributes: [{ trait_type: "Size", value: "50 ml" }],
    });
    for (const key of ["priceUsdc6", "msrpAmount", "msrpCurrency", "slug", "businessId"]) {
      expect(patch).not.toHaveProperty(key);
    }
  });

  it("refuses a draft for another brand's product, and changes nothing", async () => {
    offerDraft("product-details", PRODUCT, "tpl_1");
    render(
      <DetailsTab
        template={makeTemplate({ businessId: "visora" })}
        disabled={false}
        onSave={vi.fn()}
      />,
    );
    expect(
      await screen.findByText(/Not filled: the draft was for aurora-skin/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Model")).toHaveValue("");
  });
});
