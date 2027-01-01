/**
 * What staff are told after they mint, bind, activate, claim, flag, approve,
 * resolve, recycle or resell an item, from the button to the chain's answer,
 * against a stand-in for the wallet and the contracts (test/fake-badge-chain.tsx).
 *
 * The chain can refuse a request that the wallet has already sent. These screens
 * used to drop that answer: the spinner went away and nothing was said.
 * The Assembly Line has its own file, because one click there is several requests.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keccak256, toBytes, toHex } from "viem";
import { SIGNATURE, chain } from "../../../test/fake-badge-chain";
import {
  CANCELLED,
  CONFIRMING,
  REFUSED,
  STAFF,
  UNREADABLE,
  WAITING,
  freshChainForEachTest,
  says,
  show,
  text,
} from "../../../test/grant-and-revoke";
import { AssetState, getContractsForChain, type AssetStateType } from "@tagit/contracts";
import { uidToTagId } from "@/lib/tag-utils";
import { BindTagModal } from "@/components/bind-tag-modal";
import { LifecycleConsole } from "@/components/lifecycle-console";
import { TransferModal } from "@/components/transfer-modal";
import LifecyclePage from "@/app/lifecycle/page";
import ResolveDetailPage from "@/app/resolve/[id]/page";
import ConsolePage from "@/app/test/console/page";
import { LifecycleContent } from "@/app/test/lifecycle/lifecycle-content";

vi.mock("@rainbow-me/rainbowkit", () => ({
  ConnectButton: () => null,
  useConnectModal: () => ({ openConnectModal: undefined }),
}));

const { TAGITCore } = getContractsForChain(84532);
const OWNER = "0x1111111111111111111111111111111111111111";
const BUYER = "0x2222222222222222222222222222222222222222";
const UID = "04:A1:B2:C3:D4:E5:F6";
const CHALLENGE = toHex(toBytes("challenge47"));

freshChainForEachTest();
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 401 })),
  );
  chain.wallets[STAFF] = {
    capabilities: {
      MINTER: 1,
      BINDER: 1,
      ACTIVATOR: 1,
      CLAIMER: 1,
      FLAGGER: 1,
      RESOLVER: 1,
      RECYCLER: 1,
    },
  };
});

const named = (name: string | RegExp) => () => screen.getAllByRole("button", { name }).at(-1)!;
const fill = (placeholder: string, value: string, nth = 0) =>
  fireEvent.change(screen.getAllByPlaceholderText(placeholder)[nth], { target: { value } });
/** Opens the address form of an action on the Digital Twin Console. */
const addressForm = (action: string) => () => {
  fireEvent.click(named(action)());
  fill("0x… recipient address", BUYER);
};
/** Loads item 47 on the lifecycle test page. */
const resume = async () => {
  fill("Token ID (e.g., 9)", "47");
  fireEvent.click(screen.getByPlaceholderText("Token ID (e.g., 9)").nextElementSibling!);
  await waitFor(() => expect(text()).toMatch(/Step [2-7]:/));
};

const resolvePage = <ResolveDetailPage params={Promise.resolve({ id: "47" })} />;
const twinConsole = <LifecycleConsole tokenId={47n} />;
const bindModal = <BindTagModal open onOpenChange={() => {}} tokenId={47n} />;
const transferModal = <TransferModal open onOpenChange={() => {}} tokenId={47n} />;

interface Case {
  screenName: string;
  page: React.ReactNode;
  state: AssetStateType;
  approvals?: number;
  owner?: `0x${string}`;
  /** Everything staff do before they press the button. */
  prepare?: () => void | Promise<void>;
  button: () => HTMLElement;
  request: { name: string; args: unknown[] };
  done: RegExp;
  /** Binding asks for a signature first. */
  signs?: boolean;
}

const cases: Case[] = [
  {
    screenName: "Resolve page, approve",
    page: resolvePage,
    state: AssetState.FLAGGED,
    approvals: 1,
    button: named(/^Approve with this wallet/),
    request: { name: "approveResolve", args: [47n, BUYER] },
    done: /approval confirmed\./i,
  },
  {
    screenName: "Resolve page, execute",
    page: resolvePage,
    state: AssetState.FLAGGED,
    approvals: 2,
    button: named("Execute Resolve & Transfer"),
    request: { name: "resolve", args: [47n, BUYER] },
    done: /item resolved\./i,
  },
  {
    screenName: "Lifecycle page, mint",
    page: <LifecyclePage />,
    state: AssetState.RECYCLED,
    prepare: () => fill("data:application/json;base64,...", "ipfs://item"),
    button: named("Mint"),
    request: { name: "mint", args: [STAFF, keccak256(toBytes("ipfs://item"))] },
    done: /item minted\./i,
  },
  {
    screenName: "Lifecycle page, bind",
    page: <LifecyclePage />,
    state: AssetState.MINTED,
    prepare: () => {
      fill("19", "47");
      fill(UID, UID);
    },
    button: named("Bind Tag"),
    request: {
      name: "bindTag",
      args: [47n, `0x${"04a1b2c3d4e5f6".padEnd(64, "0")}`, CHALLENGE, SIGNATURE],
    },
    done: /tag bound\./i,
    signs: true,
  },
  {
    screenName: "Lifecycle page, claim",
    page: <LifecyclePage />,
    state: AssetState.ACTIVATED,
    prepare: () => {
      fill("19", "47", 1);
      fill("0x...", BUYER);
    },
    button: named("Claim"),
    request: { name: "claim", args: [47n, BUYER] },
    done: /item claimed\./i,
  },
  {
    screenName: "Lifecycle page, activate",
    page: <LifecyclePage />,
    state: AssetState.BOUND,
    button: named("Activate →"),
    request: { name: "activate", args: [47n] },
    done: /item activated\./i,
  },
  {
    screenName: "Lifecycle page, flag",
    page: <LifecyclePage />,
    state: AssetState.CLAIMED,
    button: named("Flag →"),
    request: { name: "flag", args: [47n] },
    done: /item flagged\./i,
  },
  {
    screenName: "Lifecycle page, recycle",
    page: <LifecyclePage />,
    state: AssetState.FLAGGED,
    button: named("Recycle →"),
    request: { name: "recycle", args: [47n] },
    done: /item recycled\./i,
  },
  {
    screenName: "Digital Twin Console, activate",
    page: twinConsole,
    state: AssetState.BOUND,
    button: named("Activate"),
    request: { name: "activate", args: [47n] },
    done: /item activated\./i,
  },
  {
    screenName: "Digital Twin Console, flag",
    page: twinConsole,
    state: AssetState.BOUND,
    button: named("Flag"),
    request: { name: "flag", args: [47n] },
    done: /item flagged\./i,
  },
  {
    screenName: "Digital Twin Console, recycle",
    page: twinConsole,
    state: AssetState.BOUND,
    button: named("Recycle"),
    request: { name: "recycle", args: [47n] },
    done: /item recycled\./i,
  },
  {
    screenName: "Digital Twin Console, claim",
    page: twinConsole,
    state: AssetState.ACTIVATED,
    prepare: addressForm("Claim"),
    button: named("Claim"),
    request: { name: "claim", args: [47n, BUYER] },
    done: /item claimed\./i,
  },
  {
    screenName: "Digital Twin Console, resell",
    page: twinConsole,
    state: AssetState.CLAIMED,
    owner: STAFF,
    prepare: addressForm("Resell"),
    button: named("Resell"),
    request: { name: "transferAsset", args: [47n, BUYER] },
    done: /item passed to its new owner\./i,
  },
  {
    screenName: "Digital Twin Console, approve",
    page: twinConsole,
    state: AssetState.FLAGGED,
    prepare: addressForm("Resolve"),
    button: named("Approve (1 of 2)"),
    request: { name: "approveResolve", args: [47n, BUYER] },
    done: /approval confirmed\./i,
  },
  {
    screenName: "Digital Twin Console, resolve",
    page: twinConsole,
    state: AssetState.FLAGGED,
    approvals: 2,
    prepare: addressForm("Resolve"),
    button: named("Resolve"),
    request: { name: "resolve", args: [47n, BUYER] },
    done: /item resolved\./i,
  },
  {
    screenName: "Bind window",
    page: bindModal,
    state: AssetState.MINTED,
    prepare: () => fill(UID, UID),
    button: named("Bind Tag"),
    request: { name: "bindTag", args: [47n, uidToTagId(UID), CHALLENGE, SIGNATURE] },
    done: /tag bound\./i,
    signs: true,
  },
  {
    screenName: "Transfer window",
    page: transferModal,
    state: AssetState.ACTIVATED,
    prepare: () => fill("0x...", BUYER),
    button: named("Transfer"),
    request: { name: "claim", args: [47n, BUYER] },
    done: /item claimed\./i,
  },
  {
    screenName: "Console test page, mint",
    page: <ConsolePage />,
    state: AssetState.MINTED,
    button: named("Mint new"),
    request: { name: "mint", args: [STAFF, keccak256(toBytes(`ipfs://tagit/console/${STAFF}`))] },
    done: /item minted\./i,
  },
  {
    screenName: "Lifecycle test page, bind",
    page: <LifecycleContent />,
    state: AssetState.MINTED,
    prepare: async () => {
      await resume();
      fill(UID, UID);
    },
    button: named("Bind Tag (Manual)"),
    request: { name: "bindTag", args: [47n, uidToTagId(UID), CHALLENGE, SIGNATURE] },
    done: /tag bound\./i,
    signs: true,
  },
  {
    screenName: "Lifecycle test page, activate",
    page: <LifecycleContent />,
    state: AssetState.BOUND,
    prepare: resume,
    button: named(/^Simulate First NFC Scan/),
    request: { name: "activate", args: [47n] },
    done: /item activated\./i,
  },
  {
    screenName: "Lifecycle test page, claim",
    page: <LifecycleContent />,
    state: AssetState.ACTIVATED,
    prepare: async () => {
      await resume();
      fill("0x...", BUYER);
    },
    button: named("Claim Ownership"),
    request: { name: "claim", args: [47n, BUYER] },
    done: /item claimed\./i,
  },
  {
    screenName: "Lifecycle test page, flag",
    page: <LifecycleContent />,
    state: AssetState.CLAIMED,
    prepare: resume,
    button: named("Flag Asset"),
    request: { name: "flag", args: [47n] },
    done: /item flagged\./i,
  },
  {
    screenName: "Lifecycle test page, approve",
    page: <LifecycleContent />,
    state: AssetState.FLAGGED,
    approvals: 1,
    prepare: resume,
    button: named(/^Approve with this wallet/),
    request: { name: "approveResolve", args: [47n, BUYER] },
    done: /approval confirmed\./i,
  },
  {
    screenName: "Lifecycle test page, execute",
    page: <LifecycleContent />,
    state: AssetState.FLAGGED,
    approvals: 2,
    prepare: resume,
    button: named("Execute Resolve & Transfer"),
    request: { name: "resolve", args: [47n, BUYER] },
    done: /item resolved\./i,
  },
  {
    screenName: "Lifecycle test page, recycle",
    page: <LifecycleContent />,
    state: AssetState.RECYCLED,
    prepare: resume,
    button: named("Recycle Asset (Optional)"),
    request: { name: "recycle", args: [47n] },
    done: /item recycled\./i,
  },
];

/** Opens the screen on item 47 and does everything up to the button. */
async function open({ page, state, approvals, owner, prepare, button }: Case) {
  const recipient = approvals ? BUYER : undefined;
  chain.items[47] = { owner: owner ?? OWNER, state, approvals, recipient };
  await show(page);
  await waitFor(() => expect(screen.getAllByRole("button").length).toBeGreaterThan(0));
  await vi.waitFor(async () => prepare?.());
  await waitFor(() => expect(button()).toBeEnabled());
}

/** What the alerts on the page say. The Lifecycle page also keeps a history, which is no alert. */
const alerts = () =>
  screen
    .queryAllByRole("alert")
    .map((alert) => alert.textContent)
    .join(" ");

describe.each(cases)("$screenName", (c) => {
  const { button, done, signs } = c;
  const request = { to: TAGITCore, ...c.request };

  it("says done only after the chain confirms", async () => {
    chain.choice = null;
    chain.verdict = null;
    await open(c);
    fireEvent.click(button());
    await says(WAITING);
    expect(text()).not.toMatch(done);

    chain.choice = "send";
    await says(CONFIRMING);
    expect(text()).not.toMatch(done);

    chain.verdict = "confirm";
    await says(done);
    expect(document.querySelector('a[href*="/tx/0x"]')).not.toBeNull();
    expect(chain.requests).toEqual([request]);
  });

  it.each([
    ["staff cancel in the wallet", () => void (chain.choice = "cancel"), CANCELLED],
    ["the wallet turns it down", () => void (chain.choice = "refuse"), REFUSED],
    ["the chain refuses it", () => void (chain.verdict = "refuse"), REFUSED],
  ])("says so when %s, and staff can try again", async (_why, arrange, message) => {
    arrange();
    await open(c);
    fireEvent.click(button());
    await says(message);
    expect(alerts()).toMatch(message);
    expect(text()).not.toMatch(done);
    expect(button()).toBeEnabled();

    chain.choice = "send";
    chain.verdict = "confirm";
    fireEvent.click(button());
    await says(done);
    expect(alerts()).not.toMatch(message);
    expect(chain.requests).toEqual([request, request]);
  });

  it("does not claim that nothing changed when the result could not be read", async () => {
    chain.verdict = "lost";
    await open(c);
    fireEvent.click(button());
    await says(UNREADABLE);
    expect(text()).not.toMatch(/nothing changed/i);
    expect(text()).not.toMatch(done);
    expect(document.querySelector('a[href*="/tx/0x"]')).not.toBeNull();
  });

  it.runIf(signs)("says so when staff cancel the signature, and sends nothing", async () => {
    chain.signing = null;
    await open(c);
    fireEvent.click(button());
    await says(WAITING);

    chain.signing = "cancel";
    await says(CANCELLED);
    expect(chain.requests).toEqual([]);
    expect(button()).toBeEnabled();

    chain.signing = "sign";
    fireEvent.click(button());
    await says(done);
    expect(alerts()).not.toMatch(CANCELLED);
    expect(chain.requests).toEqual([request]);
    expect(chain.signatures).toBe(2);
  });
});

describe("Digital Twin Console", () => {
  const stateIs = (name: string) =>
    waitFor(() => expect(screen.getByText(/^state/).textContent).toBe(`state ${name}`), {
      timeout: 3000,
    });

  /** Presses it once the page knows what this wallet may do. */
  const press = async (name: string) => {
    await waitFor(() => expect(named(name)()).toBeEnabled());
    fireEvent.click(named(name)());
  };

  it("reads the item again after every action, not only after the first", async () => {
    chain.items[47] = { owner: OWNER, state: AssetState.BOUND };
    await show(twinConsole);
    await stateIs("Bound");
    await press("Activate");
    await stateIs("Activated");
    await press("Flag");
    await stateIs("Flagged");
    await press("Recycle");
    await stateIs("Recycled");
  });

  it("tells how the latest action ended, not an older one", async () => {
    chain.items[47] = { owner: OWNER, state: AssetState.BOUND };
    chain.verdict = "refuse";
    await show(twinConsole);
    await stateIs("Bound");
    await press("Activate");
    await says(REFUSED);

    chain.verdict = "confirm";
    await press("Flag");
    await says(/item flagged\./i);
    expect(text()).not.toMatch(REFUSED);
  });

  it("keeps a typed address when the chain refuses the request", async () => {
    chain.items[47] = { owner: OWNER, state: AssetState.ACTIVATED };
    chain.verdict = "refuse";
    await show(twinConsole);
    await stateIs("Activated");
    await press("Claim");
    fill("0x… recipient address", BUYER);
    await press("Claim");
    await says(REFUSED);
    expect(screen.getByPlaceholderText("0x… recipient address")).toHaveValue(BUYER);
  });
});

describe("Lifecycle page", () => {
  it("keeps the refusal in the list of recent events, in plain words", async () => {
    chain.verdict = "refuse";
    await show(<LifecyclePage />);
    fireEvent.click(named("Mint")());
    await says(REFUSED);
    const events = screen.getByText(/^Recent Events/).parentElement!;
    expect(events.textContent).toMatch(/mint tx sent/i);
    expect(events.textContent).toMatch(/mint: the contract refused this\. nothing changed\./i);
  });
});
