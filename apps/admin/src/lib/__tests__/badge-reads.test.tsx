/**
 * Reading badges and capabilities, from the hooks to the screens, against a
 * stand-in for the deployed contracts (test/fake-badge-chain.tsx).
 *
 * A read that failed must never look like "holds nothing", and a guard must
 * never let anyone in on anything but a clear yes.
 */
import { Suspense, type ReactNode } from "react";
import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chain, onFakeChain } from "../../../test/fake-badge-chain";
import {
  BadgeIds,
  Capabilities,
  CapabilityIds,
  IdentityBadgeABI,
  TAGITAccessABI,
  getContractsForChain,
  useBadgeCheck,
  useBadges,
  useCapabilities,
} from "@tagit/contracts";
import { BadgeGate, RequireAnyBadge, RequireBadge, ShowIfBadge } from "@tagit/auth";
import BadgesPage from "@/app/badges/page";
import CapabilitiesPage from "@/app/capabilities/page";
import UsersPage from "@/app/users/page";
import UserDetailPage from "@/app/users/[address]/page";

const HOLDER = "0x1111111111111111111111111111111111111111";
const NOBODY = "0x2222222222222222222222222222222222222222";
// Two of the wallets the users list and the holder counts look at.
const LISTED = "0x92C438dd4E806439e422f82d20047c1D168a1154";
const LISTED_2 = "0xd2Af1892FFcDeDE9E91d7780166bac505A2D5fcd";

const { IdentityBadge, TAGITAccess } = getContractsForChain(84532);

/** The chain fails to answer about one badge out of the seven. */
const refuseOneBadge = () => {
  chain.refuse = (to, _name, args) => to === IdentityBadge && args[1] === BigInt(BadgeIds.RETAILER);
};

beforeEach(() => chain.reset());
afterEach(() => onlineManager.setOnline(true));

describe("the console's contract definitions", () => {
  const reads = (abi: readonly { type: string; name?: string; stateMutability?: string }[]) =>
    abi.filter((f) => f.type === "function" && f.stateMutability === "view").map((f) => f.name);

  it("offer only reads the deployed contracts have", () => {
    expect(reads(IdentityBadgeABI).sort()).toEqual(["hasIdentity", "locked"]);
    expect(reads(TAGITAccessABI).sort()).toEqual(["hasCapability", "requireCapability"]);
  });
});

describe("the hooks", () => {
  it("useBadges lists exactly the badges the wallet holds", async () => {
    chain.wallets[HOLDER] = { badges: [BadgeIds.KYC_L1, BadgeIds.LAW_ENFORCEMENT] };
    const { result } = renderHook(() => useBadges(HOLDER), { wrapper: await onFakeChain() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.badgeIds).toEqual([BadgeIds.KYC_L1, BadgeIds.LAW_ENFORCEMENT]);
    expect(result.current.badges).toEqual([
      { id: BadgeIds.KYC_L1, name: "KYC Level 1" },
      { id: BadgeIds.LAW_ENFORCEMENT, name: "Law Enforcement" },
    ]);
  });

  it("useCapabilities lists exactly the capabilities held, and how often each was granted", async () => {
    chain.wallets[HOLDER] = { capabilities: { MINTER: 1, RESOLVER: 2 } };
    const { result } = renderHook(() => useCapabilities(HOLDER), { wrapper: await onFakeChain() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.capabilities).toEqual([Capabilities.MINTER, Capabilities.RESOLVER]);
    expect(result.current.copies).toMatchObject({
      [Capabilities.MINTER]: 1,
      [Capabilities.RESOLVER]: 2,
    });
  });

  it("useBadgeCheck says yes for a badge held and no for one that is not", async () => {
    chain.wallets[HOLDER] = { badges: [BadgeIds.KYC_L2] };
    const wrapper = await onFakeChain();
    const { result } = renderHook(
      () => [useBadgeCheck(HOLDER, BadgeIds.KYC_L2), useBadgeCheck(HOLDER, BadgeIds.KYC_L3)],
      { wrapper },
    );
    await waitFor(() => expect(result.current.every((r) => !r.isLoading)).toBe(true));
    expect(result.current.map((r) => [r.hasBadge, r.balance, r.error])).toEqual([
      [true, 1n, null],
      [false, 0n, null],
    ]);
  });

  it("one missing answer fails the whole badge read", async () => {
    chain.wallets[HOLDER] = { badges: [BadgeIds.KYC_L1] };
    refuseOneBadge();
    const { result } = renderHook(() => useBadges(HOLDER), { wrapper: await onFakeChain() });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.badgeIds).toEqual([]);
  });

  it("one missing answer fails the whole capability read", async () => {
    chain.wallets[HOLDER] = { capabilities: { MINTER: 1 } };
    chain.refuse = (to, _name, args) => to === TAGITAccess && args[1] === CapabilityIds.FLAGGER;
    const { result } = renderHook(() => useCapabilities(HOLDER), { wrapper: await onFakeChain() });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.capabilities).toEqual([]);
  });

  it("a badge once confirmed is dropped when a later read fails", async () => {
    chain.wallets[HOLDER] = { badges: [BadgeIds.KYC_L1] };
    const { result } = renderHook(
      () => ({ list: useBadges(HOLDER), one: useBadgeCheck(HOLDER, BadgeIds.KYC_L1) }),
      { wrapper: await onFakeChain() },
    );
    await waitFor(() => expect(result.current.one.hasBadge).toBe(true));
    await waitFor(() => expect(result.current.list.badgeIds).toEqual([BadgeIds.KYC_L1]));
    chain.refuse = () => true;
    await act(async () => {
      await Promise.all([result.current.list.refetch(), result.current.one.refetch()]);
    });
    await waitFor(() => expect(result.current.list.error).not.toBeNull());
    expect(result.current.list.badgeIds).toEqual([]);
    expect(result.current.one.hasBadge).toBe(false);
  });

  it.each([
    ["the chain has not answered", () => void (chain.silent = true)],
    ["the browser is offline", () => onlineManager.setOnline(false)],
  ])("still counts as loading while %s", async (_why, arrange) => {
    arrange();
    const { result } = renderHook(
      () => [useBadges(HOLDER), useCapabilities(HOLDER), useBadgeCheck(HOLDER, BadgeIds.KYC_L1)],
      { wrapper: await onFakeChain() },
    );
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(result.current.map((r) => r.isLoading)).toEqual([true, true, true]);
  });

  it("asks nothing, and is not loading, without an address", async () => {
    const { result } = renderHook(
      () => [
        useBadges(undefined),
        useCapabilities(undefined),
        useBadgeCheck(undefined, BadgeIds.KYC_L1),
      ],
      { wrapper: await onFakeChain() },
    );
    expect(result.current.map((r) => r.isLoading)).toEqual([false, false, false]);
  });
});

describe("the badge guards", () => {
  const no = <span>no entry</span>;
  const guards: [string, (inside: ReactNode) => ReactNode][] = [
    [
      "RequireBadge",
      (c) => (
        <RequireBadge badgeId={BadgeIds.GOV_MIL} fallback={no}>
          {c}
        </RequireBadge>
      ),
    ],
    [
      "RequireAnyBadge",
      (c) => (
        <RequireAnyBadge badgeIds={[BadgeIds.KYC_L3, BadgeIds.GOV_MIL]} fallback={no}>
          {c}
        </RequireAnyBadge>
      ),
    ],
    ["ShowIfBadge", (c) => <ShowIfBadge badgeId={BadgeIds.GOV_MIL}>{c}</ShowIfBadge>],
    [
      "BadgeGate",
      (c) => (
        <BadgeGate badgeId={BadgeIds.GOV_MIL} unauthorized={no}>
          {c}
        </BadgeGate>
      ),
    ],
  ];
  /** Kept out on the chain's answer, not for want of a wallet or while loading. */
  const expectKeptOut = async () => {
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(chain.asked).toBeGreaterThan(0);
    expect(document.body.textContent).toMatch(/^(no entry)?$/);
  };

  it.each(guards)("%s lets a real holder in", async (_name, guard) => {
    chain.wallets[HOLDER] = { badges: [BadgeIds.GOV_MIL] };
    render(guard(<span>inside</span>), { wrapper: await onFakeChain(HOLDER) });
    expect(await screen.findByText("inside")).toBeInTheDocument();
  });

  it.each(guards)("%s keeps out a wallet without the badge", async (_name, guard) => {
    chain.wallets[HOLDER] = { badges: [BadgeIds.GOV_MIL] };
    chain.wallets[NOBODY] = { badges: [BadgeIds.KYC_L1] };
    render(guard(<span>inside</span>), { wrapper: await onFakeChain(NOBODY) });
    await expectKeptOut();
  });

  it.each(guards)("%s keeps a real holder out when the read fails", async (_name, guard) => {
    chain.wallets[HOLDER] = { badges: [BadgeIds.GOV_MIL] };
    chain.refuse = () => true;
    render(guard(<span>inside</span>), { wrapper: await onFakeChain(HOLDER) });
    await expectKeptOut();
  });
});

describe("the screens", () => {
  const show = async (page: ReactNode, wallet?: typeof HOLDER) => {
    const wrapper = await onFakeChain(wallet);
    await act(async () => {
      render(<Suspense fallback={null}>{page}</Suspense>, { wrapper });
    });
  };
  const userPage = (address: string) => <UserDetailPage params={Promise.resolve({ address })} />;
  /** The users-list row of a wallet, as text. */
  const row = async (wallet: string) =>
    (await screen.findByText(`${wallet.slice(0, 6)}...${wallet.slice(-4)}`)).closest("tr")!
      .textContent;
  /** The number in the card or table row that has this heading. */
  const beside = (label: string, container: string) =>
    screen.getAllByText(label)[0].closest(container)!.textContent;

  it("user page shows the badges, KYC level and capabilities really held", async () => {
    chain.wallets[HOLDER] = { badges: [BadgeIds.KYC_L1], capabilities: { RESOLVER: 1 } };
    await show(userPage(HOLDER));
    expect(await screen.findByText("KYC Level 1")).toBeInTheDocument();
    expect(await screen.findByText("Resolver")).toBeInTheDocument();
    expect(document.body.textContent).toMatch(/Level 1Verified.*Level 2Not Verified/);
    expect(document.body.textContent).not.toMatch(/granted twice|x2/);
  });

  it("user page says when one revoke would not be enough", async () => {
    chain.wallets[HOLDER] = { capabilities: { RESOLVER: 2, MINTER: 1 } };
    await show(userPage(HOLDER));
    expect((await screen.findByText("Resolver")).parentElement!.textContent).toContain("x2");
    expect(screen.getByText("Minter").parentElement!.textContent).not.toContain("x");
    expect(document.body.textContent).toMatch(/each revoke removes one/i);
  });

  it("users list shows what each wallet holds", async () => {
    chain.wallets[LISTED] = { badges: [BadgeIds.KYC_L1], capabilities: { RESOLVER: 2 } };
    await show(<UsersPage />);
    expect(await row(LISTED)).toMatch(/KYC Level 1.*Resolver/);
    expect(await row(LISTED_2)).toMatch(/None.*None/);
  });

  it("users list says Unknown, not None, for the read that failed", async () => {
    chain.wallets[LISTED] = { badges: [BadgeIds.KYC_L1], capabilities: { RESOLVER: 1 } };
    refuseOneBadge();
    await show(<UsersPage />);
    const text = await row(LISTED);
    expect(text).toMatch(/Unknown.*Resolver/);
    expect(text).not.toContain("None");
  });

  it("users list keeps a wallet it could not read when staff filter by badge", async () => {
    refuseOneBadge();
    await show(<UsersPage />);
    await row(LISTED);
    fireEvent.click(screen.getByText("KYC L1"));
    expect(await row(LISTED)).toContain("Unknown");
  });

  it("badges page counts the listed wallets that hold each badge", async () => {
    chain.wallets[LISTED] = { badges: [BadgeIds.KYC_L1, BadgeIds.KYC_L2] };
    chain.wallets[LISTED_2] = { badges: [BadgeIds.KYC_L1] };
    await show(<BadgesPage />);
    await waitFor(() => expect(beside("Total Badge Holders", "div")).toContain("3"));
    const holders = screen.getAllByText("Holders").map((h) => h.parentElement!.parentElement!);
    expect(holders.map((h) => h.textContent)).toEqual([
      "Holders2",
      "Holders1",
      "Holders0",
      "Holders0",
      "Holders0",
      "Holders0",
      "Holders0",
    ]);
  });

  it("badges page says Unknown, not 0, for a badge it could not read", async () => {
    refuseOneBadge();
    await show(<BadgesPage />);
    await waitFor(() => expect(beside("Total Badge Holders", "div")).toContain("Unknown"));
    const holders = screen.getAllByText("Holders").map((h) => h.parentElement!.parentElement!);
    expect(holders.map((h) => h.textContent).filter((t) => t === "HoldersUnknown")).toHaveLength(1);
  });

  it("capabilities page says Unknown, not 0, when the counts could not be read", async () => {
    chain.refuse = () => true;
    await show(<CapabilitiesPage />);
    await waitFor(() => expect(beside("Total Grants", "div")).toContain("Unknown"));
    expect(screen.getAllByText("Unknown")).toHaveLength(8);
  });

  it("top bar shows the connected wallet's badges, and none when the read fails", async () => {
    chain.wallets[HOLDER] = { badges: [BadgeIds.MANUFACTURER] };
    const { useCurrentUser } = await import("@tagit/auth");
    const { result } = renderHook(() => useCurrentUser(), { wrapper: await onFakeChain(HOLDER) });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.badges).toEqual([{ id: BadgeIds.MANUFACTURER, name: "Manufacturer" }]);
    chain.refuse = () => true;
    const again = renderHook(() => useCurrentUser(), { wrapper: await onFakeChain(HOLDER) });
    await waitFor(() => expect(again.result.current.isLoading).toBe(false));
    expect(again.result.current.badges).toEqual([]);
  });
});
