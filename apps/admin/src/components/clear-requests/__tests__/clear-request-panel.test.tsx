/**
 * The owner's request to clear a report, on the Resolve page (SEC-RESET-002
 * section 11, flow B). From the review's own list: THE STOLEN WARNING SHOWS.
 * And: approve can name no other owner, and stays off until staff say they
 * asked their own customer.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClearRequestList } from "../clear-request-list";
import { ClearRequestNotice } from "../clear-request-notice";
import { ClearRequestPanel } from "../clear-request-panel";

const row = (over: Record<string, unknown> = {}) => ({
  id: "3",
  tokenId: "47",
  itemName: "Field Jacket",
  reason: "got-it-back",
  tappedAt: "2026-12-29T12:00:00.000Z",
  createdAt: "2026-12-29T12:01:00.000Z",
  report: { kind: "lost", at: "2026-12-28T09:00:00.000Z" },
  needsCustomerCheck: false,
  status: "open",
  decision: null,
  ...over,
});
const STOLEN = { report: { kind: "stolen", at: null }, needsCustomerCheck: true };

let rows: unknown[];
let reads: { status: number; body?: unknown };
let write: { status: number; body: unknown } | "no answer";
const posts: Array<{ path: string; body: unknown }> = [];
const onChanged = vi.fn();

beforeEach(() => {
  rows = [row()];
  reads = { status: 200 };
  write = { status: 200, body: { ok: true, resolved: true } };
  posts.length = 0;
  onChanged.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method !== "POST")
        return Response.json(reads.body ?? { ok: true, requests: rows }, { status: reads.status });
      posts.push({ path, body: JSON.parse(String(init.body)) });
      if (write === "no answer") throw new TypeError("network");
      return Response.json(write.body, { status: write.status });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const panel = (approvals: number, reported: boolean) => (
  <ClearRequestPanel tokenId="47" reported={reported} approvals={approvals} onChanged={onChanged} />
);
const show = async (approvals = 0, reported = true) => {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(panel(approvals, reported));
  });
  return view;
};
const button = (name: RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = async (name: RegExp) => act(async () => void fireEvent.click(button(name)));
const page = () => document.body.textContent ?? "";

describe("the panel on an item's Resolve page", () => {
  it("shows the reason, the tap with its time, and what was reported", async () => {
    await show();
    expect(page()).toMatch(/Owner saysGot it back/);
    expect(page()).toContain(
      `Owner tapped the tag${new Date("2026-12-29T12:00:00.000Z").toLocaleString()}`,
    );
    expect(page()).toMatch(/Reported asLost/);
    expect(page()).toMatch(/goes back to the owner it has now, and to nobody else/);
  });

  it("says nothing when the owner has not asked", async () => {
    rows = [];
    await show();
    expect(page()).toBe("");
  });

  it("a list that cannot be read is said, not taken for 'no request'", async () => {
    reads = { status: 503, body: { error: "down" } };
    await show();
    expect(screen.getByRole("alert").textContent).toMatch(/could not be checked/);
  });

  it.each([
    ["stolen", STOLEN, /reported stolen/],
    [
      "no reason on record",
      { report: { kind: null, at: null }, needsCustomerCheck: true },
      /no record of why/,
    ],
  ])("%s: the warning shows, and approve waits for the tick", async (_name, over, words) => {
    rows = [row(over)];
    await show();
    const alert = screen.getByRole("alert").textContent ?? "";
    expect(alert).toMatch(words);
    expect(alert).toMatch(/may not be the rightful owner/);
    expect(button(/^approve/i).disabled).toBe(true);
    await click(/^approve/i);
    expect(posts).toEqual([]);

    fireEvent.click(screen.getByRole("checkbox"));
    await click(/^approve/i);
    expect(posts).toEqual([
      { path: "/api/catalog-proxy/clear-requests/3/approve", body: { customerConfirmed: true } },
    ]);
  });

  it("a tick made for one request does not count for the next", async () => {
    rows = [row(STOLEN)];
    write = { status: 409, body: { message: "This request already has an answer" } };
    await show();
    fireEvent.click(screen.getByRole("checkbox"));
    rows = [row({ ...STOLEN, id: "4" })];
    await click(/^approve/i);
    expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(false);
    expect(button(/^approve/i).disabled).toBe(true);
  });

  it("a decline written for one request is not sent for the next", async () => {
    write = { status: 409, body: { message: "This request already has an answer" } };
    await show();
    await click(/^decline$/i);
    expect(page()).toMatch(/kept for good\. Leave out names, addresses and phone numbers/);
    fireEvent.change(screen.getByLabelText(/only staff see this/i), {
      target: { value: "Still missing" },
    });
    rows = [row({ id: "4" })];
    await click(/decline the request/i);
    expect(screen.queryByLabelText(/only staff see this/i)).toBeNull();
    await click(/^decline$/i);
    expect(screen.getByLabelText<HTMLTextAreaElement>(/only staff see this/i).value).toBe("");
    expect(button(/decline the request/i).disabled).toBe(true);
  });

  it("without a warning approve sends no claim about a customer, and never an owner", async () => {
    await show(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button(/^approve/i).textContent).toMatch(/1 of 2 so far/);
    await click(/^approve/i);
    expect(posts[0]!.body).toEqual({ customerConfirmed: false });
    expect(page()).toMatch(/back with the same owner/);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(document.querySelector('input[placeholder^="0x"]')).toBeNull();
  });

  it("no answer to an approve sends staff to look first", async () => {
    write = "no answer";
    await show();
    await click(/^approve/i);
    expect(screen.getByRole("status").textContent).toMatch(/before you press Approve again/);
  });

  it("decline needs a reason, sends it, and says an earlier approval stays", async () => {
    write = { status: 200, body: { ok: true } };
    await show(1);
    await click(/^decline$/i);
    expect(page()).toMatch(/Declining does not take it back/);
    expect(button(/decline the request/i).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/only staff see this/i), {
      target: { value: "  Still missing " },
    });
    await click(/decline the request/i);
    expect(posts).toEqual([
      { path: "/api/catalog-proxy/clear-requests/3/decline", body: { reason: "Still missing" } },
    ]);
    expect(page()).toMatch(/Declined\. The owner sees that in the app; the item stays reported/);
  });

  it("an answered request shows its answer and no buttons", async () => {
    rows = [
      row({
        ...STOLEN,
        status: "declined",
        decision: {
          reason: "Still missing",
          actor: "ana@example.com",
          at: "2026-12-29T13:00:00.000Z",
        },
      }),
    ];
    await show();
    expect(page()).toMatch(/Declined/);
    expect(page()).toMatch(/Still missing/);
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("the report was cleared some other way while the request is still open", () => {
  it("nothing can be answered, and it says why", async () => {
    rows = [row(STOLEN)];
    await show(0, false);
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(page()).toMatch(/The owner's last request/);
    expect(page()).toMatch(/no longer reported.*closes by itself/);
    expect(page()).not.toMatch(/Waiting for your answer|asks to clear|If you approve/);
  });

  it("a decline that is being written goes away too", async () => {
    const view = await show();
    await click(/^decline$/i);
    fireEvent.change(screen.getByLabelText(/only staff see this/i), { target: { value: "No" } });
    await act(async () => view.rerender(panel(0, false)));
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.queryByLabelText(/only staff see this/i)).toBeNull();
    expect(posts).toEqual([]);
  });

  it("an answer that is on record still shows as it is", async () => {
    rows = [
      row({
        status: "cleared",
        decision: { reason: null, actor: "ana@example.com", at: "2026-12-29T13:00:00.000Z" },
      }),
    ];
    await show(0, false);
    expect(page()).toMatch(/StatusCleared/);
    expect(page()).not.toMatch(/closes by itself/);
  });

  it("the server's no to a late decline is shown, and the page looks again", async () => {
    write = { status: 409, body: { message: "This item is no longer reported" } };
    await show();
    await click(/^decline$/i);
    fireEvent.change(screen.getByLabelText(/only staff see this/i), { target: { value: "No" } });
    await click(/decline the request/i);
    expect(screen.getByRole("status").textContent).toMatch(/no longer reported/);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
});

describe("the notice on the Assets page", () => {
  const notice = async () =>
    act(async () => void render(<ClearRequestNotice tokenId="47" asOf={1} />));

  it("says what the owner says and leads to the request; it answers nothing by itself", async () => {
    await notice();
    expect(page()).toMatch(/The owner asks to clear this report/);
    expect(page()).toMatch(/Owner says: Got it back/);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/resolve/47");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(posts).toEqual([]);
  });

  it("a theft: the same warning as on the Resolve page", async () => {
    rows = [row(STOLEN)];
    await notice();
    expect(screen.getByRole("alert").textContent).toMatch(
      /reported stolen.*may not be the rightful owner/,
    );
  });

  it.each(["cleared", "declined", "closed"])(
    "a request that is %s is not shown",
    async (status) => {
      // Newest first: an older one that is open would be a mistake to show.
      rows = [row({ id: "4", status }), row()];
      await notice();
      expect(page()).toBe("");
    },
  );

  it("nobody asked: nothing; could not be read: said", async () => {
    rows = [];
    await notice();
    expect(page()).toBe("");
    cleanup();
    reads = { status: 503, body: { error: "down" } };
    await notice();
    expect(screen.getByRole("alert").textContent).toMatch(/could not be checked/);
  });
});

describe("the list on the Resolve queue", () => {
  const list = async () => act(async () => void render(<ClearRequestList />));

  it("names each item, marks a theft, and leads to the item", async () => {
    rows = [row(), row({ id: "4", tokenId: "52", itemName: null, ...STOLEN })];
    await list();
    expect(page()).toMatch(/#47Field Jacket/);
    expect(screen.getAllByText("Reported stolen")).toHaveLength(1);
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/resolve/47",
      "/resolve/52",
    ]);
    // It answers nothing by itself.
    expect(screen.queryByRole("button", { name: /approve|decline/i })).toBeNull();
  });

  it("is not there when nobody asks, and says so when it cannot be loaded", async () => {
    rows = [];
    await list();
    expect(page()).toBe("");
    cleanup();
    reads = { status: 500, body: { message: "down" } };
    await list();
    expect(screen.getByRole("alert").textContent).toMatch(/some may be waiting/);
  });
});
