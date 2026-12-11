import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { BindingStation } from "../binding-station";

/**
 * ADMIN-UX-1, part 2: at the binding station the next step is a large button,
 * and exceptions show on the main view, not only behind their tab. These are
 * display changes: no test here presses a button that binds or activates.
 */

// The station talks to a card reader over a local socket. None here.
vi.mock("@/lib/nfc-bridge", () => ({
  useNfcBridge: () => ({
    wsConnected: false,
    readerConnected: false,
    readerName: null,
    card: null,
    bridgeVersion: null,
    error: null,
    config: { url: "ws://127.0.0.1:8237", token: "" },
    ready: false,
    request: vi.fn(),
    setConfig: vi.fn(),
  }),
}));

const TPL = "tpl_01ABC";
const BAT = "bat_01XYZ";

type Tok = {
  tokenId: string;
  lifecycle: string;
  tagUid: string | null;
  serial: string;
  chainState?: string;
};
const bound = (id: string, chainState = "BOUND"): Tok => ({
  tokenId: id,
  lifecycle: "bound",
  tagUid: `04${id}`,
  serial: `SN-${id}`,
  chainState,
});
const unbound = (id: string): Tok => ({
  tokenId: id,
  lifecycle: "minted",
  tagUid: null,
  serial: `SN-${id}`,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

type Route = [RegExp, () => Response];
const statusRoute = (tokens: Tok[]): Route => [
  /\/api\/catalog-proxy\/batches\/bat_01XYZ$/,
  () =>
    json({
      ok: true,
      batch: { id: BAT, templateId: TPL, size: tokens.length, state: "minted" },
      progress: { expected: tokens.length, minted: tokens.length, tokens },
    }),
];
const exceptionsRoute = (count: number | "fail"): Route => [
  /\/api\/catalog-proxy\/binding\/exceptions\?batchId=bat_01XYZ$/,
  () =>
    count === "fail"
      ? json({ error: "upstream down" }, 502)
      : json({
          ok: true,
          exceptions: Array.from({ length: count }, (_, i) => ({
            id: i + 1,
            type: "chip_defective_prebind",
            tokenId: String(80 + i),
            reason: "cracked chip",
          })),
        }),
];
const TEMPLATE_ROUTE: Route = [
  /\/api\/catalog-proxy\/templates\/tpl_01ABC$/,
  () => json({ ok: true, template: { id: TPL, priceUsdc6: "24000000" }, versions: [] }),
];

/** Answer requests by address; anything else fails loudly. */
function stubFetch(routes: Route[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const route = routes.find(([pattern]) => pattern.test(url));
    if (!route) throw new Error(`unexpected request in test: ${url}`);
    void init;
    return route[1]();
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const writes = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.filter(
    ([, init]) => ((init as RequestInit | undefined)?.method ?? "GET") !== "GET",
  );

const renderStation = (role: "admin" | "viewer" = "admin") =>
  render(
    <BindingStation
      batchId={BAT}
      role={role}
      templateId={TPL}
      exceptionsTab={<div>the exception log</div>}
    />,
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("binding station: exceptions on the main view", () => {
  it("counts them, and a button opens the log", async () => {
    const fetchMock = stubFetch([
      statusRoute([bound("71"), unbound("72"), unbound("73")]),
      exceptionsRoute(2),
      TEMPLATE_ROUTE,
    ]);
    renderStation();

    const offer = await screen.findByTestId("exceptions-offer");
    expect(offer).toHaveTextContent(
      "2 exceptions logged for this batch: skipped chips, reassigned binds or void + remint.",
    );
    expect(screen.getByTestId("exceptions-tab-count")).toHaveTextContent("· 2");

    fireEvent.click(within(offer).getByRole("button", { name: "Open the exception log" }));
    expect(await screen.findByText("the exception log")).toBeInTheDocument();
    // Reading the count never writes anything.
    expect(writes(fetchMock)).toHaveLength(0);
  });

  it("one exception reads in the singular", async () => {
    stubFetch([statusRoute([bound("71"), unbound("72")]), exceptionsRoute(1), TEMPLATE_ROUTE]);
    renderStation();
    expect(await screen.findByTestId("exceptions-offer")).toHaveTextContent(
      "1 exception logged for this batch",
    );
  });

  it("none logged: no line and no count on the tab", async () => {
    stubFetch([statusRoute([bound("71"), unbound("72")]), exceptionsRoute(0), TEMPLATE_ROUTE]);
    renderStation();
    await screen.findByText(/1 to go/);
    await waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes("/exceptions?"))).toBe(
        true,
      ),
    );
    expect(screen.queryByTestId("exceptions-offer")).not.toBeInTheDocument();
    expect(screen.queryByTestId("exceptions-tab-count")).not.toBeInTheDocument();
  });

  it("the list cannot be read: nothing is claimed, and the station still works", async () => {
    stubFetch([statusRoute([bound("71"), unbound("72")]), exceptionsRoute("fail"), TEMPLATE_ROUTE]);
    renderStation();
    expect(await screen.findByText(/Next up: token #72/)).toBeInTheDocument();
    expect(screen.queryByTestId("exceptions-offer")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /exception log/i })).toHaveTextContent(
      /^Exception log$/,
    );
  });
});

describe("binding station: Activate & list is the main button once items are bound", () => {
  it("part bound: the offer's button is the filled one", async () => {
    stubFetch([statusRoute([bound("71"), unbound("72")]), exceptionsRoute(0), TEMPLATE_ROUTE]);
    renderStation();
    const offer = await screen.findByTestId("activate-offer");
    const button = within(offer).getByRole("button", { name: /activate & list/i });
    expect(button).toHaveClass("bg-primary");
    expect(button).not.toHaveClass("border-input");
  });
});

describe("binding station: the next step when the batch is complete", () => {
  it("bound items wait: the next step goes to Activate & list, which still confirms", async () => {
    const fetchMock = stubFetch([
      statusRoute([bound("71"), bound("72")]),
      exceptionsRoute(0),
      TEMPLATE_ROUTE,
    ]);
    renderStation();

    const next = await screen.findByRole("region", {
      name: "Next: activate & list the 2 bound items",
    });
    expect(screen.getByText(/Batch complete/)).toBeInTheDocument();
    expect(screen.getByText(/No exceptions logged\./)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/list price/i)).toHaveValue("24"));

    fireEvent.click(within(next).getByRole("button", { name: /go to activate & list/i }));
    await waitFor(() => expect(screen.getByLabelText(/list price/i)).toHaveFocus());
    // Moving there runs nothing: the panel's own two presses do.
    expect(writes(fetchMock)).toHaveLength(0);
    expect(screen.getByRole("button", { name: /^activate & list 2$/i })).toBeInTheDocument();
  });

  it("one bound item reads in the singular", async () => {
    stubFetch([statusRoute([bound("71")]), exceptionsRoute(0), TEMPLATE_ROUTE]);
    renderStation();
    expect(
      await screen.findByRole("region", { name: "Next: activate & list the bound item" }),
    ).toBeInTheDocument();
  });

  it("a read-only role sees the step, but cannot press it", async () => {
    stubFetch([statusRoute([bound("71")]), exceptionsRoute(0), TEMPLATE_ROUTE]);
    renderStation("viewer");
    const next = await screen.findByRole("region", {
      name: "Next: activate & list the bound item",
    });
    expect(within(next).getByRole("button", { name: /go to activate & list/i })).toBeDisabled();
  });

  it("nothing waits for activation: the next step is the next batch", async () => {
    stubFetch([
      statusRoute([bound("71", "CLAIMED"), bound("72", "CLAIMED")]),
      exceptionsRoute(3),
      TEMPLATE_ROUTE,
    ]);
    renderStation();
    const next = await screen.findByRole("region", { name: "Next: bind another batch" });
    expect(within(next).getByRole("link", { name: /open the binding station/i })).toHaveAttribute(
      "href",
      "/station",
    );
    expect(screen.getByText(/3 exceptions logged; see below\./)).toBeInTheDocument();
  });

  it("a batch that did not load is not called complete", async () => {
    stubFetch([
      [/\/api\/catalog-proxy\/batches\/bat_01XYZ$/, () => json({ error: "no such batch" }, 404)],
      exceptionsRoute(0),
    ]);
    renderStation();
    expect(await screen.findByTestId("station-empty")).toHaveTextContent(
      "No items to bind for this batch.",
    );
    expect(screen.getByText("no such batch")).toBeInTheDocument();
    expect(screen.queryByText(/Batch complete/)).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^Next:/ })).not.toBeInTheDocument();
  });
});
