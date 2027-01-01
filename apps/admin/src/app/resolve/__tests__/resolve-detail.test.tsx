/**
 * The Resolve detail page, where staff decide who gets a flagged item back.
 *
 * It must state only what the chain told it. It used to show a sample owner
 * history, sample tag checks and the owner's wallet as the person who flagged
 * the item, on every item. The last block pins the approve and execute steps.
 */
import { Suspense } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssetState } from "@tagit/contracts";

const OWNER = "0x1111111111111111111111111111111111111111";
const RIGHTFUL = "0x2222222222222222222222222222222222222222";
const OTHER = "0x3333333333333333333333333333333333333333";
const ZERO = "0x0000000000000000000000000000000000000000";

const chain = vi.hoisted(() => ({
  asset: null as unknown,
  approvals: {} as Record<string, unknown>,
  approveResolve: vi.fn(),
  resolve: vi.fn(),
}));

vi.mock("wagmi", async (original) => ({
  ...(await original<typeof import("wagmi")>()),
  useChainId: () => 84532,
  useAccount: () => ({ address: "0x4444444444444444444444444444444444444444", isConnected: true }),
}));
vi.mock("@/components/require-capability", async (original) => ({
  ...(await original<typeof import("@/components/require-capability")>()),
  RequireCapability: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@tagit/contracts", async (original) => {
  const idle = { isPending: false, isConfirming: false, isSuccess: false, error: null };
  return {
    ...(await original<typeof import("@tagit/contracts")>()),
    useAsset: () => ({ asset: chain.asset, isLoading: false, error: null, refetch: vi.fn() }),
    useTagByToken: () => ({ data: undefined }),
    useApproveResolve: () => ({ ...idle, approveResolve: chain.approveResolve }),
    useResolve: () => ({ ...idle, resolve: chain.resolve }),
    useResolveApprovalStatus: () => ({ refetch: vi.fn(), ...chain.approvals }),
  };
});

import ResolveDetailPage from "../[id]/page";

function onChain(
  state: AssetState,
  approvals: { count?: bigint; to?: string; done?: boolean } = {},
) {
  const fiveDaysAgo = Math.floor(Date.now() / 1000) - 5 * 24 * 60 * 60;
  chain.asset = { owner: OWNER, timestamp: BigInt(fiveDaysAgo), state, flags: 0, reserved: 0 };
  chain.approvals = {
    approvalCount: approvals.count ?? 0n,
    recipient: approvals.to ?? ZERO,
    quorumReached: approvals.done ?? false,
  };
}

/** Everything the page says, with every folded section opened. */
async function pageText(): Promise<string> {
  const params = Promise.resolve({ id: "47" });
  await act(async () => {
    render(
      <Suspense fallback={null}>
        <ResolveDetailPage params={params} />
      </Suspense>,
    );
  });
  const folded = screen.queryAllByRole("button", {
    name: /ownership chain|verification attempts|related flags/i,
  });
  // One section starts open: click only those that hide their content.
  for (const b of folded) if (!b.nextElementSibling) fireEvent.click(b);
  return document.body.textContent ?? "";
}

beforeEach(() => {
  chain.approveResolve.mockReset();
  chain.resolve.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 401 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Resolve detail page: nothing invented", () => {
  it("shows no sample owners, tag checks or related items", async () => {
    onChain(AssetState.FLAGGED);
    const text = await pageText();
    expect(text).toContain("#47");
    expect(text).not.toMatch(/0xManufac|0xDistribu|0xRetailer|0xVerifier/);
    expect(text).not.toMatch(/New York|Los Angeles|Chicago/);
    expect(text).not.toMatch(/\d+ (transfers|failed|assets)/);
  });

  it("does not name the owner, or anyone, as the one who flagged the item", async () => {
    onChain(AssetState.FLAGGED);
    const text = await pageText();
    expect(text).not.toMatch(/flagger/i);
    // Once, as the owner.
    expect(text.split(OWNER.slice(0, 6)).length - 1).toBe(1);
  });

  it("claims no previous state, past resolutions or flag transaction", async () => {
    onChain(AssetState.FLAGGED);
    const text = await pageText();
    expect(text).not.toMatch(/Was [A-Z]|previous state|past resolutions/i);
    expect(document.querySelector('a[href*="/tx/"]')).toBeNull();
  });

  it("says what is missing and links to the item's own page", async () => {
    onChain(AssetState.FLAGGED);
    expect(await pageText()).toMatch(/not available here yet/i);
    expect(document.querySelector('a[href="/assets/47"]')).not.toBeNull();
  });

  it("keeps the real flag time", async () => {
    onChain(AssetState.FLAGGED);
    expect(await pageText()).toMatch(/Flagged 5d/);
  });

  it("does not call an item flagged when it is not", async () => {
    onChain(AssetState.CLAIMED);
    const text = await pageText();
    expect(text).toMatch(/cannot be resolved/);
    expect(text).not.toMatch(/Flagged \d|Flag Details|Time Open|Priority/);
    expect(screen.queryByText(/^flagged$/i)).toBeNull();
  });
});

describe("Resolve detail page: approve and execute", () => {
  it("starts from a typed address and approves for exactly that address", async () => {
    onChain(AssetState.FLAGGED);
    await pageText();
    fireEvent.click(screen.getByRole("button", { name: /start resolution/i }));
    fireEvent.change(screen.getByPlaceholderText("0x..."), { target: { value: RIGHTFUL } });
    fireEvent.change(screen.getByPlaceholderText("Resolution notes..."), {
      target: { value: "Checked with the owner" },
    });
    fireEvent.click(screen.getByRole("button", { name: /begin approval/i }));
    fireEvent.click(screen.getByRole("button", { name: /approve with this wallet \(1st of 2\)/i }));
    expect(chain.approveResolve).toHaveBeenCalledExactlyOnceWith(47n, RIGHTFUL);
    expect(screen.queryByRole("button", { name: /execute resolve/i })).toBeNull();
  });

  it("uses the locked recipient for the second approval, and offers no execute yet", async () => {
    onChain(AssetState.FLAGGED, { count: 1n, to: RIGHTFUL });
    await pageText();
    fireEvent.click(screen.getByRole("button", { name: /approve with this wallet \(2nd of 2\)/i }));
    expect(chain.approveResolve).toHaveBeenCalledExactlyOnceWith(47n, RIGHTFUL);
    expect(screen.queryByRole("button", { name: /execute resolve/i })).toBeNull();
  });

  it("warns and keeps the locked recipient when another address was typed", async () => {
    onChain(AssetState.FLAGGED);
    await pageText();
    fireEvent.click(screen.getByRole("button", { name: /start resolution/i }));
    fireEvent.change(screen.getByPlaceholderText("0x..."), { target: { value: OTHER } });
    fireEvent.change(screen.getByPlaceholderText("Resolution notes..."), {
      target: { value: "Checked with the owner" },
    });
    // Someone else's approval lands while the box is open.
    onChain(AssetState.FLAGGED, { count: 1n, to: RIGHTFUL });
    fireEvent.click(screen.getByRole("button", { name: /begin approval/i }));
    expect(document.body.textContent).toMatch(/first approver locked recipient/i);
    fireEvent.click(screen.getByRole("button", { name: /approve with this wallet/i }));
    expect(chain.approveResolve).toHaveBeenCalledExactlyOnceWith(47n, RIGHTFUL);
  });

  it("executes to the locked recipient once both approvals are in", async () => {
    onChain(AssetState.FLAGGED, { count: 2n, to: RIGHTFUL, done: true });
    await pageText();
    expect(screen.queryByRole("button", { name: /approve with this wallet/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /execute resolve/i }));
    expect(chain.resolve).toHaveBeenCalledExactlyOnceWith(47n, RIGHTFUL);
  });

  it("offers no resolution on an item that is not flagged", async () => {
    onChain(AssetState.CLAIMED);
    await pageText();
    expect(screen.queryByRole("button", { name: /start resolution|approve|execute/i })).toBeNull();
  });
});

describe("Resolve detail page: an owner's open request", () => {
  const open = {
    id: "3",
    tokenId: "47",
    itemName: null,
    reason: "found-it",
    tappedAt: "2026-12-29T12:00:00.000Z",
    createdAt: "2026-12-29T12:01:00.000Z",
    report: { kind: "lost", at: null },
    needsCustomerCheck: false,
    status: "open",
    decision: null,
  };
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).includes("/clear-requests")
          ? Response.json({ ok: true, requests: [open] })
          : new Response("{}", { status: 401 }),
      ),
    );
  });

  it.each([
    ["FLAGGED", AssetState.FLAGGED, 2],
    ["CLAIMED", AssetState.CLAIMED, 0],
    ["RECYCLED", AssetState.RECYCLED, 0],
  ] as const)("%s: answered only while the chain says it is flagged", async (_name, state, n) => {
    onChain(state);
    const text = await pageText();
    expect(text).toMatch(/Owner saysFound it/);
    expect(screen.queryAllByRole("button", { name: /^approve \(|^decline$/i })).toHaveLength(n);
  });
});
