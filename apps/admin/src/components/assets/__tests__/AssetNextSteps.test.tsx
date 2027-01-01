import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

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

describe("a flagged item: the owner has asked to clear the report", () => {
  const REQUESTS = "/api/catalog-proxy/clear-requests?tokenId=55";
  let state = 5;
  let asked = true;
  const stub = () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/catalog-proxy/lifecycle/55") {
        return json({
          tokenId: "55",
          state,
          stateName: state === 5 ? "FLAGGED" : "CLAIMED",
          owner: "0x0000000000000000000000000000000000000abc",
          saleState: "none",
          preFlagState: 4,
          preFlagStateName: "CLAIMED",
          approvals: 0,
          quorum: 2,
          recipient: null,
          quorumReached: false,
        });
      }
      if (url === REQUESTS) {
        const request = {
          id: "3",
          tokenId: "55",
          itemName: null,
          reason: "found-it",
          tappedAt: "2026-12-29T12:00:00.000Z",
          createdAt: "2026-12-29T12:01:00.000Z",
          report: { kind: "lost", at: null },
          needsCustomerCheck: false,
          status: "open",
          decision: null,
        };
        return json({ ok: true, requests: asked ? [request] : [] });
      }
      return json({ ok: true, tokenId: "55", actions: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    return {
      reads: () => fetchMock.mock.calls.filter(([url]) => String(url) === REQUESTS).length,
      writes: () =>
        fetchMock.mock.calls.filter(([, init]) => (init?.method ?? "GET") !== "GET").length,
    };
  };
  const renderCard = (role: "admin" | "editor" | "viewer" | null) =>
    render(
      <LifecycleCard
        tokenId="55"
        stateCode={state}
        role={role}
        onBind={vi.fn()}
        onChanged={vi.fn()}
      />,
    );
  const NOTICE = /the owner asks to clear this report/i;

  afterEach(() => {
    state = 5;
    asked = true;
  });

  it("is said above the buttons, and leads to the request", async () => {
    const sent = stub();
    renderCard("admin");
    const notice = await screen.findByText(NOTICE);
    const link = screen.getByRole("link", { name: /review the owner's request/i });
    expect(link).toHaveAttribute("href", "/resolve/55");
    const resolve = screen.getByRole("button", { name: /^resolve$/i });
    expect(notice.compareDocumentPosition(resolve)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(sent.writes()).toBe(0);
  });

  it("a request made while the page is open shows after Refresh", async () => {
    asked = false;
    const sent = stub();
    renderCard("admin");
    await screen.findByText(/Approvals 0\/2/);
    await waitFor(() => expect(sent.reads()).toBeGreaterThan(0));
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    asked = true;
    fireEvent.click(screen.getByTitle("Refresh status"));
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
  });

  it.each(["editor", "viewer", null] as const)(
    "role %s: cannot read requests, so none are asked for",
    async (role) => {
      const sent = stub();
      renderCard(role);
      await screen.findByText(/Approvals 0\/2/);
      expect(sent.reads()).toBe(0);
      expect(screen.queryByText(/could not be checked/)).not.toBeInTheDocument();
    },
  );

  it("an item that is not reported: nothing is asked for", async () => {
    state = 4;
    const sent = stub();
    renderCard("admin");
    await screen.findByText(/No owner actions yet/);
    expect(sent.reads()).toBe(0);
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });
});
