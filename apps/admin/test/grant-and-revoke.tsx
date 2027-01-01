/**
 * What the tests of the console's requests share: the words it may use for each
 * ending, and a console with a member of staff connected to the fake chain.
 */
import { Suspense, type ReactNode } from "react";
import { focusManager } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect } from "vitest";
import { chain, onFakeChain } from "./fake-badge-chain";

export const STAFF = "0x3333333333333333333333333333333333333333";
/** One of the wallets the holder counts and the users list look at. */
export const LISTED = "0x92C438dd4E806439e422f82d20047c1D168a1154";

export const WAITING = /waiting for your wallet/i;
export const CONFIRMING = /waiting for the network to confirm/i;
export const DONE = /(grant|revoke) confirmed|granted!|revoked!|successfully/i;
export const CANCELLED = /cancelled this in your wallet.*nothing changed/i;
export const REFUSED = /refused.*nothing changed/i;
export const UNREADABLE = /result could not be read.*check the transaction/i;

export const text = () => document.body.textContent ?? "";
export const says = (words: RegExp) =>
  waitFor(() => expect(text()).toMatch(words), { timeout: 3000 });

export async function show(page: ReactNode, wallet: typeof STAFF | null = STAFF) {
  const wrapper = await onFakeChain(wallet ?? undefined);
  await act(async () => {
    render(<Suspense fallback={null}>{page}</Suspense>, { wrapper });
  });
}

export function freshChainForEachTest() {
  beforeEach(() => chain.reset());
  afterEach(() => {
    // Lets go of a request that a test left waiting.
    chain.reset();
    focusManager.setFocused(undefined);
  });
}
