import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ActingBrandBanner } from "../acting-brand-banner";

/** TAP-T16: the banner a platform admin sees while creating for a brand. */

describe("ActingBrandBanner", () => {
  const reload = vi.fn();
  beforeEach(() => {
    reload.mockReset();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, reload },
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("names the brand and says what being in this mode means", () => {
    render(<ActingBrandBanner brandId="aurora" />);
    const banner = screen.getByRole("status");
    expect(banner.getAttribute("data-acting-brand")).toBe("aurora");
    expect(banner.textContent).toContain("Creating for brand aurora");
    expect(banner.textContent).toContain("what you make belongs to it");
  });

  it("Stop clears the choice on the server, then loads the page afresh", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, acting: null })));
    vi.stubGlobal("fetch", fetchMock);
    render(<ActingBrandBanner brandId="aurora" />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    // The banner also reads the product list for its next step (ADMIN-UX-1).
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][];
    const posts = calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(1);
    const [url, init] = posts[0] as [string, RequestInit];
    expect(url).toBe("/api/brand-proxy/acting");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ businessId: null });
  });

  it("says so and stays when it could not stop", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 502 })),
    );
    render(<ActingBrandBanner brandId="aurora" />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await screen.findByText("Could not stop. Try again.");
    expect(reload).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Stop" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("offers the brand's next step from its product list (ADMIN-UX-1)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/catalog-proxy/templates"
          ? new Response(
              JSON.stringify({
                ok: true,
                templates: [
                  {
                    id: "tpl_1",
                    name: "Day Cream",
                    status: "draft",
                    version: 0,
                    businessId: "aurora",
                  },
                ],
              }),
            )
          : new Response("{}", { status: 404 }),
      ),
    );
    render(<ActingBrandBanner brandId="aurora" />);
    const next = await screen.findByRole("link", { name: /Next: Publish Day Cream/ });
    expect(next.getAttribute("href")).toBe("/catalog/tpl_1");
  });

  it("shows no next step when the product list cannot be read", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 502 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ActingBrandBanner brandId="aurora" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: /Next:/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });
});
