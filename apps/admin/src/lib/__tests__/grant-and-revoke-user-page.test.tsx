/**
 * Granting and revoking on the page of one user, from the button to the
 * chain's answer, against a stand-in for the wallet and the contracts
 * (test/fake-badge-chain.tsx).
 *
 * The console may say "done" only when the chain has confirmed it. A refused
 * revoke used to leave every revoke button switched off.
 * Every other ending must be told as it is, and must leave staff able to try again.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { chain } from "../../../test/fake-badge-chain";
import {
  CANCELLED,
  CONFIRMING,
  DONE,
  LISTED,
  REFUSED,
  UNREADABLE,
  WAITING,
  freshChainForEachTest,
  says,
  show,
  text,
} from "../../../test/grant-and-revoke";
import { BadgeIds, CapabilityIds, getContractsForChain } from "@tagit/contracts";
import UsersPage from "@/app/users/page";
import UserDetailPage from "@/app/users/[address]/page";

const HOLDER = "0x1111111111111111111111111111111111111111";

const { IdentityBadge, CapabilityBadge } = getContractsForChain(84532);

freshChainForEachTest();

describe.each([
  {
    kind: "badge",
    names: ["KYC Level 1", "Retailer"],
    args: [BigInt(BadgeIds.KYC_L1), BigInt(BadgeIds.RETAILER)],
    call: { to: IdentityBadge, name: "revokeIdentity" },
  },
  {
    kind: "capability",
    names: ["Minter", "Flagger"],
    args: [CapabilityIds.MINTER, CapabilityIds.FLAGGER],
    call: { to: CapabilityBadge, name: "revokeCapability" },
  },
])("User page, revoke a $kind", ({ names, args, call }) => {
  /** The button in the same small box as the badge or capability. */
  const button = (name: string) =>
    within(screen.getByText(name).parentElement!).getByRole("button");
  const request = (i: number) => ({ ...call, args: [HOLDER, args[i]] });

  beforeEach(async () => {
    chain.wallets[HOLDER] = {
      badges: [BadgeIds.KYC_L1, BadgeIds.RETAILER],
      capabilities: { MINTER: 1, FLAGGER: 1 },
    };
    await show(<UserDetailPage params={Promise.resolve({ address: HOLDER })} />);
    await screen.findByText(names[0]);
  });

  it("says where it stands, and done only after the chain confirms", async () => {
    chain.choice = null;
    chain.verdict = null;
    fireEvent.click(button(names[0]));
    await says(WAITING);
    chain.choice = "send";
    await says(CONFIRMING);
    expect(text()).not.toMatch(DONE);
    expect(button(names[1])).toBeDisabled();
    chain.verdict = "confirm";
    await says(DONE);
    await waitFor(() => expect(screen.queryByText(names[0])).toBeNull(), { timeout: 4000 });
    expect(button(names[1])).toBeEnabled();
    expect(chain.requests).toEqual([request(0)]);
  });

  it.each([
    ["staff cancel in the wallet", () => void (chain.choice = "cancel"), CANCELLED],
    ["the wallet turns it down", () => void (chain.choice = "refuse"), REFUSED],
    ["the chain refuses it", () => void (chain.verdict = "refuse"), REFUSED],
    ["the result could not be read", () => void (chain.verdict = "lost"), UNREADABLE],
  ])("frees every button when %s", async (_why, arrange, message) => {
    arrange();
    fireEvent.click(button(names[0]));
    await says(message);
    expect(text()).not.toMatch(DONE);
    await waitFor(() => expect(button(names[0])).toBeEnabled());
    expect(document.querySelector(".animate-spin")).toBeNull();

    chain.choice = "send";
    chain.verdict = "confirm";
    fireEvent.click(button(names[1]));
    await says(DONE);
    expect(text()).not.toMatch(message);
    expect(chain.requests).toEqual([request(0), request(1)]);
  });
});

describe.each([
  {
    kind: "badge",
    title: "Grant Badge",
    names: ["KYC Level 1", "KYC Level 2"],
    call: { to: IdentityBadge, name: "grantIdentity" },
    args: [BigInt(BadgeIds.KYC_L1), BigInt(BadgeIds.KYC_L2)],
  },
  {
    kind: "capability",
    title: "Grant Capability",
    names: ["Minter", "Binder"],
    call: { to: CapabilityBadge, name: "grantCapability" },
    args: [CapabilityIds.MINTER, CapabilityIds.BINDER],
  },
])("User page, grant a $kind", ({ title, names, call, args }) => {
  const open = () => {
    fireEvent.click(screen.getByRole("button", { name: title }));
    return within(screen.getByRole("dialog"));
  };
  const grant = (name: string) => {
    const box = open();
    fireEvent.click(box.getByRole("button", { name }));
    fireEvent.click(box.getByRole("button", { name: title }));
  };
  const closed = () =>
    waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 3000 });
  const request = (i: number) => ({ ...call, args: [HOLDER, args[i]] });

  beforeEach(async () => {
    await show(<UserDetailPage params={Promise.resolve({ address: HOLDER })} />);
    await says(/No badges assigned.*No capabilities granted/);
  });

  it("shows a refusal by the chain, and staff can try again", async () => {
    chain.verdict = "refuse";
    grant(names[0]);
    await says(REFUSED);
    expect(text()).not.toMatch(DONE);
    chain.verdict = "confirm";
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: title }));
    await says(DONE);
    expect(chain.requests).toEqual([request(0), request(0)]);
  });

  it("opens clean after a grant, and can grant another", async () => {
    grant(names[0]);
    await says(DONE);
    await closed();
    await screen.findByText(names[0]);
    const box = open();
    expect(text()).not.toMatch(DONE);
    expect(box.getByRole("button", { name: title })).toBeDisabled();
    fireEvent.click(box.getByRole("button", { name: names[1] }));
    fireEvent.click(box.getByRole("button", { name: title }));
    await says(DONE);
    expect(chain.requests).toEqual([request(0), request(1)]);
  });

  it("opens clean after a refusal", async () => {
    chain.choice = "cancel";
    grant(names[0]);
    await says(CANCELLED);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await closed();
    open();
    expect(text()).not.toMatch(CANCELLED);
  });

  it("keeps the result when the dialog is closed while waiting", async () => {
    chain.verdict = null;
    grant(names[0]);
    await says(CONFIRMING);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await closed();
    open();
    expect(text()).toMatch(CONFIRMING);
    chain.verdict = "confirm";
    await says(DONE);
    await closed();
    expect(await screen.findByText(names[0])).toBeInTheDocument();
  });
});

describe("Users list", () => {
  it("says it is a fixed list of wallets, not every holder", async () => {
    chain.wallets[LISTED] = { badges: [BadgeIds.KYC_L1] };
    await show(<UsersPage />);
    await says(/4 wallets on this list/i);
    expect(text()).toMatch(/not every holder/i);
    expect(text()).toMatch(/4 of 4 wallets/i);
    expect(text()).not.toMatch(/\d holders/i);
  });
});
