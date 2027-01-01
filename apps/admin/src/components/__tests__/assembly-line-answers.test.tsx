/**
 * The Assembly Line when a step does not go through, against a stand-in for the
 * wallet and the contracts (test/fake-badge-chain.tsx).
 *
 * One click mints, binds and activates a whole run. When the chain refused a step
 * the page kept saying "Running…" with no way on but a reload. A retry may be
 * offered only when it is known that nothing happened: a second mint after one
 * that did go through would make every item twice.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { toBytes, toHex, zeroHash } from "viem";
import { SIGNATURE, chain } from "../../../test/fake-badge-chain";
import {
  CANCELLED,
  REFUSED,
  STAFF,
  UNREADABLE,
  freshChainForEachTest,
  says,
  show,
  text,
} from "../../../test/grant-and-revoke";
import { getContractsForChain } from "@tagit/contracts";
import { uidToTagId } from "@/lib/tag-utils";
import { AssemblyLineConsole } from "../assembly-line-console";

const UID = "04:A1:B2:C3:D4:E5:F6";

vi.mock("@/lib/nfc-bridge", () => {
  const bridge = {
    wsConnected: true,
    readerConnected: true,
    readerName: "Reader",
    card: { uid: "04:A1:B2:C3:D4:E5:F6", chip: "NTAG213", capacityBytes: 144, atr: "" },
    error: null,
    ready: true,
    request: vi.fn(),
  };
  return { useNfcBridge: () => bridge };
});

const { TAGITCore } = getContractsForChain(84532);
const mint = { to: TAGITCore, name: "batchMint", args: [[STAFF], [zeroHash]] };
const bind = {
  to: TAGITCore,
  name: "batchBind",
  args: [[1n], [uidToTagId(UID)], [toHex(toBytes("challenge1"))], SIGNATURE],
};
const activate = { to: TAGITCore, name: "batchActivate", args: [[1n]] };
const COMPLETE = /run complete — 1 chip/i;

freshChainForEachTest();

/** The row of one step in the list "Run status". */
const step = (name: string) =>
  within(screen.getByText(name, { selector: "p" }).closest<HTMLElement>(".py-3")!);
/** Taps one chip and starts the run. */
async function run() {
  await show(<AssemblyLineConsole />);
  fireEvent.click(await screen.findByRole("button", { name: /mint & bind 1 chip/i }));
}

describe.each([
  { name: "Mint", sent: [mint], rest: [bind, activate] },
  { name: "Bind", sent: [mint, bind], rest: [activate] },
  { name: "Activate", sent: [mint, bind, activate], rest: [] },
])("Assembly Line, $name", ({ name, sent, rest }) => {
  const last = sent[sent.length - 1];

  it.each([
    ["staff cancel in the wallet", () => void (chain.choice = "cancel"), CANCELLED],
    ["the wallet turns it down", () => void (chain.choice = "refuse"), REFUSED],
    ["the chain refuses it", () => void (chain.verdict = "refuse"), REFUSED],
  ])("says so when %s, and retries only that step", async (_why, arrange, message) => {
    chain.only = last.name;
    arrange();
    await run();
    await says(message);
    expect(text()).not.toMatch(COMPLETE);
    expect(step(name).queryByRole("button", { name: /check again/i })).toBeNull();

    chain.choice = "send";
    chain.verdict = "confirm";
    fireEvent.click(step(name).getByRole("button", { name: /retry/i }));
    await says(COMPLETE);
    expect(text()).not.toMatch(message);
    expect(chain.requests).toEqual([...sent, last, ...rest]);
  });

  it("never offers to send it again when the result could not be read", async () => {
    chain.only = last.name;
    chain.verdict = "lost";
    await run();
    await says(UNREADABLE);
    expect(text()).not.toMatch(/nothing changed/i);
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();

    chain.verdict = "confirm";
    fireEvent.click(step(name).getByRole("button", { name: /check again/i }));
    await says(COMPLETE);
    expect(chain.requests).toEqual([...sent, ...rest]);
  });
});

describe("Assembly Line, the signature before binding", () => {
  it("is not stuck when staff cancel it, and does not mint again", async () => {
    chain.signing = "cancel";
    await run();
    await says(CANCELLED);
    expect(chain.requests).toEqual([mint]);

    chain.signing = "sign";
    fireEvent.click(step("Bind").getByRole("button", { name: /retry/i }));
    await says(COMPLETE);
    expect(chain.requests).toEqual([mint, bind, activate]);
  });
});
