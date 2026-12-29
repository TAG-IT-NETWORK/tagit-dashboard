/**
 * The user detail page, where staff look at one wallet and grant or revoke its
 * badges and capabilities.
 *
 * It must state only what the chain told it. It used to show 8 sample items and
 * a sample history with a "KYC L2" grant on every wallet, and "Not Verified"
 * when the badges could not be read. The last block pins grant and revoke.
 */
import { Suspense } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AssetState, BadgeIds, CapabilityHashes, CapabilityIds } from "@tagit/contracts";

const WALLET = "0x1111111111111111111111111111111111111111";
const OTHER = "0x2222222222222222222222222222222222222222";

const chain = vi.hoisted(() => ({
  badges: {} as Record<string, unknown>,
  capabilities: {} as Record<string, unknown>,
  items: {} as Record<string, unknown>,
  grantBadge: vi.fn(),
  revokeBadge: vi.fn(),
  grantCapability: vi.fn(),
  revokeCapability: vi.fn(),
}));

vi.mock("wagmi", async (original) => ({
  ...(await original<typeof import("wagmi")>()),
  useChainId: () => 84532,
}));
vi.mock("@tagit/contracts", async (original) => {
  const idle = { isPending: false, isConfirming: false, isSuccess: false, error: null };
  return {
    ...(await original<typeof import("@tagit/contracts")>()),
    useBadges: () => chain.badges,
    useCapabilities: () => chain.capabilities,
    useAllAssets: () => chain.items,
    useGrantBadge: () => ({ ...idle, grantBadge: chain.grantBadge }),
    useRevokeBadge: () => ({ ...idle, revokeBadge: chain.revokeBadge }),
    useGrantCapability: () => ({ ...idle, grantCapability: chain.grantCapability }),
    useRevokeCapability: () => ({ ...idle, revokeCapability: chain.revokeCapability }),
  };
});

import UserDetailPage from "../[address]/page";

const read = { isLoading: false, error: null, refetch: vi.fn() };
const failed = { ...read, error: new Error("read failed") };

function item(tokenId: number, owner: string, state: AssetState = AssetState.CLAIMED) {
  const twoDaysAgo = Math.floor(Date.now() / 1000) - 2 * 24 * 60 * 60;
  return { tokenId: BigInt(tokenId), owner, timestamp: BigInt(twoDaysAgo), state };
}

function holds({ badgeIds = [] as number[], capabilities = [] as string[] } = {}) {
  chain.badges = { ...read, badges: [], badgeIds };
  chain.capabilities = { ...read, capabilities, copies: {} };
}

/** Everything the page says. */
async function pageText(): Promise<string> {
  const params = Promise.resolve({ address: WALLET });
  await act(async () => {
    render(
      <Suspense fallback={null}>
        <UserDetailPage params={params} />
      </Suspense>,
    );
  });
  return document.body.textContent ?? "";
}

/** The figure beside a Quick Stats label. */
function stat(label: string): string {
  const row = screen.getAllByText(label).find((el) => el.tagName === "SPAN");
  return row?.nextElementSibling?.textContent ?? "";
}

/** The button in the same small box as a badge or capability name. */
function revokeButton(name: string): HTMLElement {
  let box: HTMLElement | null = screen.getByText(name);
  while (box && !box.querySelector("button")) box = box.parentElement;
  return box!.querySelector("button")!;
}

beforeEach(() => {
  vi.clearAllMocks();
  holds();
  chain.items = { ...read, assets: [item(1, OTHER)], totalSupply: 1 };
});

describe("User detail page: nothing invented", () => {
  it("shows no sample history, wallets or transactions", async () => {
    const text = await pageText();
    expect(text).toContain(WALLET);
    expect(text).not.toMatch(/0xManufac|0xAdmin|0x1234\.\.\.|0x5678\.\.\./);
    expect(text).not.toMatch(/Asset Received|Asset Claimed|Badge Granted|Capability Granted/);
    expect(document.querySelector('a[href*="/tx/"]')).toBeNull();
    expect(text).toMatch(/activity.*not available here yet/i);
  });

  it("names no badge or capability the wallet does not hold", async () => {
    const text = await pageText();
    expect(text).not.toMatch(/KYC Level \d|MINTER|Minter/);
    expect(text).toContain("No badges assigned");
    expect(text).toContain("No capabilities granted");
  });

  it("lists the items the chain says this wallet owns, and counts only those", async () => {
    chain.items = {
      ...read,
      assets: [item(1, OTHER), item(2, WALLET), item(3, WALLET, AssetState.FLAGGED)],
      totalSupply: 3,
    };
    const text = await pageText();
    const links = [...document.querySelectorAll('a[href^="/assets/"]')];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/assets/2", "/assets/3"]);
    expect(stat("Assets Owned")).toBe("2");
    expect(text).toMatch(/#2Claimed2d ago/);
    expect(text).toMatch(/#3Flagged2d ago/);
  });

  it("says so when the wallet owns nothing", async () => {
    expect(await pageText()).toContain("No assets owned");
    expect(stat("Assets Owned")).toBe("0");
  });

  it.each([
    ["the read failed", { ...failed, assets: [], totalSupply: 0 }],
    ["one item could not be read", { ...read, assets: [item(1, WALLET)], totalSupply: 2 }],
    ["there are more items than it reads", { ...read, assets: [item(1, OTHER)], totalSupply: 900 }],
    ["the item count never arrived", { ...read, assets: [], totalSupply: 0 }],
  ])("gives no list and no count when %s", async (_why, items) => {
    chain.items = items;
    const text = await pageText();
    expect(document.querySelector('a[href^="/assets/"]')).toBeNull();
    expect(text).not.toContain("No assets owned");
    expect(stat("Assets Owned")).toBe("Unknown");
  });

  it("has no link that promises this wallet's items and opens everyone's", async () => {
    await pageText();
    expect(document.querySelector('a[href*="owner="]')).toBeNull();
  });

  it("does not say Not Verified, none or 0 when the badges could not be read", async () => {
    chain.badges = { ...failed, badges: [], badgeIds: [] };
    const text = await pageText();
    expect(text).toContain("Error loading badges");
    expect(text).not.toMatch(/Not Verified|No badges assigned/);
    expect(stat("Identity Badges")).toBe("Unknown");
  });

  it("does not say none or 0 when the capabilities could not be read", async () => {
    chain.capabilities = { ...failed, capabilities: [] };
    const text = await pageText();
    expect(text).toContain("Error loading capabilities");
    expect(text).not.toContain("No capabilities granted");
    expect(stat("Capabilities")).toBe("Unknown");
  });
});

describe("User detail page: what the chain does say", () => {
  it("shows the badges, KYC levels and capabilities the wallet holds", async () => {
    holds({ badgeIds: [BadgeIds.KYC_L1], capabilities: [CapabilityHashes.MINTER] });
    const text = await pageText();
    expect(text).toMatch(/Level 1Verified/);
    expect(text).toMatch(/Level 2Not Verified/);
    expect(text).toMatch(/Level 3Not Verified/);
    expect(text).toContain("KYC Level 1");
    expect(text).toContain("Minter");
    expect(stat("Identity Badges")).toBe("1");
    expect(stat("Capabilities")).toBe("1");
  });
});

describe("User detail page: grant and revoke", () => {
  it("grants the chosen badge to this wallet, and nothing before the second click", async () => {
    holds({ badgeIds: [BadgeIds.KYC_L1] });
    await pageText();
    fireEvent.click(screen.getByRole("button", { name: "Grant Badge" }));
    const box = within(screen.getByRole("dialog"));
    expect(box.queryByRole("button", { name: "KYC Level 1" })).toBeNull();
    expect(box.getByRole("button", { name: "Grant Badge" })).toBeDisabled();
    fireEvent.click(box.getByRole("button", { name: "KYC Level 2" }));
    expect(chain.grantBadge).not.toHaveBeenCalled();
    fireEvent.click(box.getByRole("button", { name: "Grant Badge" }));
    expect(chain.grantBadge).toHaveBeenCalledExactlyOnceWith(WALLET, BadgeIds.KYC_L2);
  });

  it("grants the chosen capability to this wallet, and nothing before the second click", async () => {
    holds({ capabilities: [CapabilityHashes.MINTER] });
    await pageText();
    fireEvent.click(screen.getByRole("button", { name: "Grant Capability" }));
    const box = within(screen.getByRole("dialog"));
    expect(box.queryByRole("button", { name: "Minter" })).toBeNull();
    expect(box.getByRole("button", { name: "Grant Capability" })).toBeDisabled();
    fireEvent.click(box.getByRole("button", { name: "Resolver" }));
    expect(chain.grantCapability).not.toHaveBeenCalled();
    fireEvent.click(box.getByRole("button", { name: "Grant Capability" }));
    expect(chain.grantCapability).toHaveBeenCalledExactlyOnceWith(WALLET, CapabilityIds.RESOLVER);
  });

  it("revokes exactly the badge clicked, once", async () => {
    holds({ badgeIds: [BadgeIds.KYC_L1, BadgeIds.RETAILER] });
    await pageText();
    fireEvent.click(revokeButton("Retailer"));
    fireEvent.click(revokeButton("KYC Level 1"));
    expect(chain.revokeBadge).toHaveBeenCalledExactlyOnceWith(WALLET, BadgeIds.RETAILER);
  });

  it("revokes exactly the capability clicked, once", async () => {
    holds({ capabilities: [CapabilityHashes.MINTER, CapabilityHashes.FLAGGER] });
    await pageText();
    fireEvent.click(revokeButton("Flagger"));
    fireEvent.click(revokeButton("Minter"));
    expect(chain.revokeCapability).toHaveBeenCalledExactlyOnceWith(WALLET, CapabilityIds.FLAGGER);
  });

  it("still lets staff grant when the badges could not be read", async () => {
    chain.badges = { ...failed, badges: [], badgeIds: [] };
    await pageText();
    fireEvent.click(screen.getByRole("button", { name: "Grant Badge" }));
    const box = within(screen.getByRole("dialog"));
    fireEvent.click(box.getByRole("button", { name: "KYC Level 2" }));
    fireEvent.click(box.getByRole("button", { name: "Grant Badge" }));
    expect(chain.grantBadge).toHaveBeenCalledExactlyOnceWith(WALLET, BadgeIds.KYC_L2);
  });
});
