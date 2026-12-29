/**
 * Granting and revoking on the Badges and Capabilities pages, from the button to the
 * chain's answer, against a stand-in for the wallet and the contracts
 * (test/fake-badge-chain.tsx).
 *
 * The console may say "done" only when the chain has confirmed it. It used to
 * say so as soon as the wallet window opened.
 * Every other ending must be told as it is, and must leave staff able to try again.
 */
import { focusManager } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
import BadgesPage from "@/app/badges/page";
import CapabilitiesPage from "@/app/capabilities/page";

const { IdentityBadge, CapabilityBadge } = getContractsForChain(84532);

freshChainForEachTest();

describe.each([
  {
    screenName: "Badges page, grant",
    page: <BadgesPage />,
    open: "Grant",
    submit: "Grant Badge",
    before: {},
    request: { to: IdentityBadge, name: "grantIdentity", args: [LISTED, BigInt(BadgeIds.KYC_L1)] },
    counts: ["0", "1"],
    readsPerCount: 28,
  },
  {
    screenName: "Badges page, revoke",
    page: <BadgesPage />,
    open: "Revoke",
    submit: "Revoke Badge",
    before: { badges: [BadgeIds.KYC_L1] },
    request: { to: IdentityBadge, name: "revokeIdentity", args: [LISTED, BigInt(BadgeIds.KYC_L1)] },
    counts: ["1", "0"],
    readsPerCount: 28,
  },
  {
    screenName: "Capabilities page, grant",
    page: <CapabilitiesPage />,
    open: "Grant",
    submit: "Grant Capability",
    before: {},
    request: { to: CapabilityBadge, name: "grantCapability", args: [LISTED, CapabilityIds.MINTER] },
    counts: ["0", "1"],
    readsPerCount: 7,
  },
  {
    screenName: "Capabilities page, revoke",
    page: <CapabilitiesPage />,
    open: "Revoke",
    submit: "Revoke Capability",
    before: { capabilities: { MINTER: 1 } },
    request: {
      to: CapabilityBadge,
      name: "revokeCapability",
      args: [LISTED, CapabilityIds.MINTER],
    },
    counts: ["1", "0"],
    readsPerCount: 7,
  },
])("$screenName", ({ page, open, submit, before, request, counts, readsPerCount }) => {
  const total = () =>
    screen.getByText(/^Total (Badge Holders|Grants)$/).nextElementSibling!.textContent;
  const button = () => screen.getByRole("button", { name: submit });
  /** Opens the first card's dialog, fills in the wallet and presses the button. */
  const send = async (wallet?: null) => {
    chain.wallets[LISTED] = before;
    await show(page, wallet);
    await waitFor(() => expect(total()).toBe(counts[0]));
    fireEvent.click(screen.getAllByRole("button", { name: open })[0]);
    fireEvent.change(screen.getByPlaceholderText("0x..."), { target: { value: LISTED } });
    fireEvent.click(button());
  };

  it("says done only after the chain confirms, then counts the holders again", async () => {
    chain.choice = null;
    chain.verdict = null;
    await send();
    await says(WAITING);
    expect(text()).toMatch(/closing this window does not cancel/i);
    expect(text()).not.toMatch(DONE);

    chain.choice = "send";
    await says(CONFIRMING);
    expect(text()).not.toMatch(DONE);
    expect(total()).toBe(counts[0]);

    const readsBefore = chain.asked;
    chain.verdict = "confirm";
    await says(DONE);
    expect(document.querySelector('a[href*="/tx/0x"]')).not.toBeNull();
    await waitFor(() => expect(total()).toBe(counts[1]));
    await waitFor(() => expect(screen.queryByPlaceholderText("0x...")).toBeNull(), {
      timeout: 3000,
    });
    expect(chain.asked - readsBefore).toBe(readsPerCount);
    expect(chain.requests).toEqual([request]);
  });

  it.each([
    ["staff cancel in the wallet", () => void (chain.choice = "cancel"), CANCELLED],
    ["the wallet turns it down", () => void (chain.choice = "refuse"), REFUSED],
    ["the chain refuses it", () => void (chain.verdict = "refuse"), REFUSED],
  ])("says so when %s, and staff can try again", async (_why, arrange, message) => {
    arrange();
    await send();
    await says(message);
    expect(text()).not.toMatch(DONE);
    expect(total()).toBe(counts[0]);
    expect(button()).toBeEnabled();

    chain.choice = "send";
    chain.verdict = "confirm";
    fireEvent.click(button());
    await says(DONE);
    expect(chain.requests).toEqual([request, request]);
  });

  it("says so when no wallet is connected", async () => {
    await send(null);
    await says(/no wallet is connected, so nothing was sent/i);
    expect(text()).not.toMatch(DONE);
    expect(button()).toBeEnabled();
    expect(chain.requests).toEqual([]);
  });

  it("stays open after a refusal, and staff can look at another tab", async () => {
    chain.verdict = "refuse";
    await send();
    await says(REFUSED);
    // Asked again now, the chain would not answer.
    chain.verdict = null;
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      // The old dialog closed itself after 1.5 seconds, whatever happened.
      await new Promise((r) => setTimeout(r, 1700));
    });
    expect(text()).toMatch(REFUSED);
    expect(button()).toBeEnabled();
  });

  it("does not claim that nothing changed when the result could not be read", async () => {
    chain.verdict = "lost";
    await send();
    await says(UNREADABLE);
    expect(text()).not.toMatch(/nothing changed/i);
    expect(text()).not.toMatch(DONE);
    expect(document.querySelector('a[href*="/tx/0x"]')).not.toBeNull();
  });
});

describe("Badges and Capabilities pages", () => {
  it.each([
    ["Badges", <BadgesPage key="b" />],
    ["Capabilities", <CapabilitiesPage key="c" />],
  ])("%s page says which wallets the counts cover", async (_name, page) => {
    await show(page);
    expect(text()).toMatch(/counts cover the 4 wallets on the users list/i);
  });
});
