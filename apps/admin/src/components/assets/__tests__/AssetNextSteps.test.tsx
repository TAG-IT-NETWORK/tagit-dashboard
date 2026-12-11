import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";

import { LifecycleCard } from "../lifecycle-card";
import { RegistryTable } from "../registry-table";
import type { RegistryRow } from "@/lib/catalog/types";

/**
 * ADMIN-UX-1, part 2: on the asset screens the way on is a button, not a
 * small link. These buttons only open pages; nothing here runs an action.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

const row = (over: Partial<RegistryRow> = {}): RegistryRow => ({
  tokenId: "71",
  restricted: false,
  name: "Visora One",
  templateId: "tpl_01ABC",
  templateVersion: 1,
  serial: "SN-71",
  lifecycle: "bound",
  bound: true,
  chainState: "BOUND",
  priceDisplay: null,
  saleState: null,
  verification: null,
  verdict: "confirmed",
  hasProductInfo: true,
  ...over,
});

describe("asset list: every minted row has an Open button", () => {
  it("opens the asset page for a minted item, and offers none for a placeholder", () => {
    render(
      <RegistryTable
        rows={[row(), row({ tokenId: "draft-3f2a", name: "Not minted", lifecycle: "draft" })]}
      />,
    );
    // (The test setup's next/link keeps only href and text; the aria-label
    // "Open asset #71" and the row-click guard are checked in the lab walk.)
    const assetLinks = screen
      .getAllByRole("link")
      .filter((a) => a.getAttribute("href")?.startsWith("/assets/"));
    // A pre-mint placeholder has no asset page to open: one link, not two.
    expect(assetLinks).toHaveLength(1);
    expect(assetLinks[0]).toHaveAttribute("href", "/assets/71");
    expect(assetLinks[0]).toHaveTextContent(/^Open$/);
    expect(screen.getByText("#draft-3f2a")).toHaveAttribute(
      "title",
      "pre-mint placeholder id — not on-chain yet",
    );
  });

  it("the empty row spans every column", () => {
    render(<RegistryTable rows={[]} />);
    const cell = screen.getByText(/No catalog items on this page/);
    expect(cell).toHaveAttribute("colspan", String(document.querySelectorAll("thead th").length));
  });
});

describe("a flagged item: the second approval is a button to the resolve page", () => {
  const FLAGGED = 5;
  const stubStatus = (over: Record<string, unknown>) => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/catalog-proxy/lifecycle/55")) {
        return json({
          tokenId: "55",
          state: FLAGGED,
          stateName: "FLAGGED",
          owner: "0x0000000000000000000000000000000000000abc",
          saleState: "none",
          preFlagState: 4,
          preFlagStateName: "CLAIMED",
          approvals: 1,
          quorum: 2,
          recipient: "0x0000000000000000000000000000000000000000",
          quorumReached: false,
          ...over,
        });
      }
      return json({ error: "not in this test" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };
  const renderCard = () =>
    render(
      <LifecycleCard
        tokenId="55"
        stateCode={FLAGGED}
        role="admin"
        onBind={vi.fn()}
        onChanged={vi.fn()}
      />,
    );

  it("quorum not reached: a button opens the resolve page", async () => {
    const fetchMock = stubStatus({});
    renderCard();
    const link = await screen.findByRole("link", {
      name: /open the resolve page for the second approval/i,
    });
    expect(link).toHaveAttribute("href", "/resolve/55");
    expect(screen.getByText(/Approvals 1\/2/)).toBeInTheDocument();
    // Showing it sends nothing but reads.
    expect(
      fetchMock.mock.calls.filter(
        ([, init]) => ((init as RequestInit | undefined)?.method ?? "GET") !== "GET",
      ),
    ).toHaveLength(0);
  });

  it("quorum reached: no second approval is needed, so no button", async () => {
    stubStatus({ approvals: 2, quorumReached: true });
    renderCard();
    const round = await screen.findByText(/quorum reached — press Resolve to finish/);
    const box = round.closest("div") as HTMLElement;
    await waitFor(() => expect(within(box).queryByRole("link")).not.toBeInTheDocument());
  });
});
