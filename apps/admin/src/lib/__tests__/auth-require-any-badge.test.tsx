/**
 * The badge-list guard of @tagit/auth, tested in the app that consumes the
 * package (the package has no test runner of its own).
 */
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const account = vi.fn();
const badges = vi.fn();
const badgeCheck = vi.fn();

vi.mock("wagmi", () => ({ useAccount: () => account() }));
vi.mock("@tagit/contracts", async (original) => ({
  ...(await original<typeof import("@tagit/contracts")>()),
  useBadges: (address: unknown) => badges(address),
  useBadgeCheck: (address: unknown, id: number) => badgeCheck(address, id),
  useCapabilityGate: () => ({ hasCapability: false, isLoading: false }),
}));

import { RequireAnyBadge } from "@tagit/auth";

const WALLET = "0x00000000000000000000000000000000000000aa";

/** What the guard shows for a wallet that holds `held`, asked for `wanted`. */
function shown(wanted: number[]): string {
  return renderToStaticMarkup(
    <RequireAnyBadge badgeIds={wanted} fallback={<span>no entry</span>}>
      <span>inside</span>
    </RequireAnyBadge>,
  );
}

function walletHolds(held: number[], extra: Record<string, unknown> = {}) {
  account.mockReturnValue({ address: WALLET, isConnected: true });
  badges.mockReturnValue({ badgeIds: held, isLoading: false, error: null, ...extra });
  // The one-badge question, answered truthfully. The guard used to ask it
  // about the first id of the list only; it must not decide anything now.
  badgeCheck.mockImplementation((_address: unknown, id: number) => ({
    hasBadge: held.includes(id),
    isLoading: false,
  }));
}

describe("RequireAnyBadge", () => {
  beforeEach(() => {
    account.mockReset();
    badges.mockReset();
    badgeCheck.mockReset();
    badgeCheck.mockReturnValue({ hasBadge: false, isLoading: false });
  });

  it("lets a wallet in that holds only the last badge of the list", () => {
    walletHolds([3]);
    expect(shown([1, 2, 3])).toContain("inside");
  });

  it("lets a wallet in that holds the first badge of the list", () => {
    walletHolds([1]);
    expect(shown([1, 2, 3])).toContain("inside");
  });

  it("shows the fallback when the wallet holds none of the list", () => {
    walletHolds([4]);
    const html = shown([1, 2, 3]);
    expect(html).toContain("no entry");
    expect(html).not.toContain("inside");
  });

  it("shows the fallback for an empty list, even to a holder of badge 0", () => {
    walletHolds([0]);
    const html = shown([]);
    expect(html).toContain("no entry");
    expect(html).not.toContain("inside");
  });

  it("shows the fallback when the read failed", () => {
    walletHolds([1], { error: new Error("rpc down") });
    const html = shown([1]);
    expect(html).toContain("no entry");
    expect(html).not.toContain("inside");
  });

  it("shows neither side while the read is running", () => {
    walletHolds([], { isLoading: true });
    const html = shown([1]);
    expect(html).not.toContain("inside");
    expect(html).not.toContain("no entry");
  });

  it("asks a visitor without a wallet to connect", () => {
    account.mockReturnValue({ address: undefined, isConnected: false });
    badges.mockReturnValue({ badgeIds: [], isLoading: false, error: null });
    const html = shown([1]);
    expect(html).toContain("connect your wallet");
    expect(html).not.toContain("inside");
  });

  it("reads the badges of the connected wallet", () => {
    walletHolds([2]);
    shown([2]);
    expect(badges).toHaveBeenCalledWith(WALLET);
  });
});
