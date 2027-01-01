/**
 * Base Sepolia's badge and item contracts, for reading them and for every request
 * the console sends them.
 *
 * The functions below are copied from the deployed contracts, not from
 * `packages/contracts`: a call to anything else is refused, as the real chain
 * refuses it. The console once asked for `getBadges`, which no contract has,
 * and tests that faked the hooks could not notice.
 *
 * Nothing here signs or reaches a network: the wallet hands its requests to this
 * file, and any method that is not faked fails the test.
 */
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { connect, createConfig, custom, mock } from "@wagmi/core";
import { WagmiProvider } from "wagmi";
import {
  decodeFunctionData,
  encodeFunctionResult,
  getAddress,
  multicall3Abi,
  pad,
  parseAbi,
  toEventSelector,
  toHex,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { baseSepolia } from "viem/chains";
import {
  AssetState,
  CapabilityIds,
  getContractsForChain,
  type AssetStateType,
  type CapabilityKey,
} from "@tagit/contracts";

const at = getContractsForChain(baseSepolia.id);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const deployed = {
  identity: parseAbi([
    "function hasIdentity(address account, uint256 badgeId) view returns (bool)",
  ]),
  access: parseAbi([
    "function hasCapability(address account, uint256 capabilityId) view returns (bool)",
    "function hasIdentity(address account, uint256 identityId) view returns (bool)",
  ]),
  capability: parseAbi([
    "function balanceOf(address account, uint256 id) view returns (uint256)",
    "function balanceOfBatch(address[] accounts, uint256[] ids) view returns (uint256[])",
    "function hasCapability(address account, uint256 capabilityId) view returns (bool)",
  ]),
  items: parseAbi([
    "function getAsset(uint256 tokenId) view returns (address assetOwner, uint64 timestamp, uint8 state, uint8 flags, uint16 reserved)",
    "function getTagByToken(uint256 tokenId) view returns (bytes32)",
    "function getResolveApprovalStatus(uint256 tokenId) view returns (uint256 approvalCount, address recipient, bool quorumReached)",
    "function totalSupply() view returns (uint256)",
  ]),
  changes: parseAbi([
    "function grantIdentity(address account, uint256 badgeId) returns (uint256 tokenId)",
    "function revokeIdentity(address account, uint256 badgeId)",
    "function grantCapability(address account, uint256 capabilityId) returns (uint256 amount)",
    "function revokeCapability(address account, uint256 capabilityId)",
    "function mint(address to, bytes32 metadata) returns (uint256 tokenId)",
    "function bindTag(uint256 tokenId, bytes32 tagHash, bytes challengeResponse, bytes oracleSignature)",
    "function activate(uint256 tokenId)",
    "function claim(uint256 tokenId, address newOwner)",
    "function flag(uint256 tokenId)",
    "function approveResolve(uint256 tokenId, address newOwner)",
    "function resolve(uint256 tokenId, address newOwner)",
    "function recycle(uint256 tokenId)",
    "function transferAsset(uint256 tokenId, address to)",
    "function batchMint(address[] recipients, bytes32[] metadata) returns (uint256[] tokenIds)",
    "function batchBind(uint256[] tokenIds, bytes32[] tagHashes, bytes[] challengeResponses, bytes oracleSignature)",
    "function batchActivate(uint256[] tokenIds)",
  ]),
};

interface Holding {
  badges?: number[];
  /** How many times each capability was granted. */
  capabilities?: Partial<Record<CapabilityKey, number>>;
}

interface Item {
  owner: Address;
  state: AssetStateType;
  tag?: Hex;
  /** How many approved giving a flagged item back, and to whom. */
  approvals?: number;
  recipient?: Address;
}

/** What the fake wallet answers when it is asked to sign. */
export const SIGNATURE: Hex = `0x${"5a".repeat(65)}`;

export const chain = {
  wallets: {} as Record<string, Holding>,
  /** The items that exist, by token id. */
  items: {} as Record<number, Item>,
  /** Refuse the calls this says yes to: (contract address, function name, arguments). */
  refuse: (_to: string, _name: string, _args: readonly unknown[]): boolean => false,
  /** Never answer. */
  silent: false,
  /** How many contract calls arrived. */
  asked: 0,
  /**
   * What the wallet does with a request: sends it, is told to cancel, or
   * turns it down itself because it would fail. null: its window is still open.
   */
  choice: "send" as "send" | "cancel" | "refuse" | null,
  /**
   * What becomes of one that was sent. "lost": the provider cannot say.
   * null: no answer yet.
   */
  verdict: "confirm" as "confirm" | "refuse" | "lost" | null,
  /** Only this function gets `choice` and `verdict`, the others go through. null: all get them. */
  only: null as string | null,
  /** Every request that reached the wallet. */
  requests: [] as { to: Address; name: string; args: readonly unknown[] }[],
  /** What the wallet does when asked to sign. null: its window is still open. */
  signing: "sign" as "sign" | "cancel" | null,
  /** How often it was asked to sign. */
  signatures: 0,
  reset() {
    this.asked = 0;
    this.choice = "send";
    this.verdict = "confirm";
    this.only = null;
    this.requests = [];
    this.signing = "sign";
    this.signatures = 0;
    this.items = {};
    sent.clear();
    this.wallets = {};
    this.refuse = () => false;
    this.silent = false;
  },
};

function holding(wallet: string): Holding {
  const key = Object.keys(chain.wallets).find((w) => same(w, wallet));
  return key ? chain.wallets[key] : {};
}
const hasBadge = (wallet: string, id: bigint) =>
  (holding(wallet).badges ?? []).includes(Number(id));
function copies(wallet: string, id: bigint): bigint {
  const key = (Object.keys(CapabilityIds) as CapabilityKey[]).find((k) => CapabilityIds[k] === id);
  return BigInt((key && holding(wallet).capabilities?.[key]) ?? 0);
}

function revert(): never {
  throw Object.assign(new Error("execution reverted"), { code: 3 });
}

/** One contract call: the encoded answer, or a revert. */
function call(to: Address, data: Hex): Hex {
  chain.asked++;
  if (same(to, at.IdentityBadge)) {
    const abi = deployed.identity;
    const { functionName, args } = decodeFunctionData({ abi, data });
    if (chain.refuse(to, functionName, args)) revert();
    return encodeFunctionResult({ abi, functionName, result: hasBadge(...args) });
  }
  if (same(to, at.TAGITAccess)) {
    const abi = deployed.access;
    const { functionName, args } = decodeFunctionData({ abi, data });
    if (chain.refuse(to, functionName, args)) revert();
    const result = functionName === "hasIdentity" ? hasBadge(...args) : copies(...args) > 0n;
    return encodeFunctionResult({ abi, functionName, result });
  }
  if (same(to, at.CapabilityBadge)) {
    const abi = deployed.capability;
    const { functionName, args } = decodeFunctionData({ abi, data });
    if (chain.refuse(to, functionName, args)) revert();
    if (functionName === "balanceOfBatch") {
      const [wallets, ids] = args;
      const result = wallets.map((w, i) => copies(w, ids[i]));
      return encodeFunctionResult({ abi, functionName, result });
    }
    if (functionName === "balanceOf")
      return encodeFunctionResult({ abi, functionName, result: copies(...args) });
    return encodeFunctionResult({ abi, functionName, result: copies(...args) > 0n });
  }
  if (same(to, at.TAGITCore)) {
    const abi = deployed.items;
    const { functionName, args } = decodeFunctionData({ abi, data });
    if (chain.refuse(to, functionName, args ?? [])) revert();
    if (functionName === "totalSupply") {
      const result = BigInt(Math.max(0, ...Object.keys(chain.items).map(Number)));
      return encodeFunctionResult({ abi, functionName, result });
    }
    const item = chain.items[Number(args[0])];
    if (!item) return revert();
    if (functionName === "getAsset")
      return encodeFunctionResult({
        abi,
        functionName,
        result: [item.owner, 1n, item.state, 0, 0],
      });
    if (functionName === "getTagByToken")
      return encodeFunctionResult({ abi, functionName, result: item.tag ?? zeroHash });
    const count = item.approvals ?? 0;
    const result = [BigInt(count), item.recipient ?? zeroAddress, count >= 2] as const;
    return encodeFunctionResult({ abi, functionName, result });
  }
  return revert();
}

function answer(to: Address, data: Hex): Hex {
  if (!same(to, baseSepolia.contracts.multicall3.address)) {
    try {
      return call(to, data);
    } catch {
      return revert();
    }
  }
  const { args } = decodeFunctionData({ abi: multicall3Abi, data });
  const result = args[0].map(({ target, callData }) => {
    try {
      return { success: true, returnData: call(target, callData) };
    } catch {
      return { success: false, returnData: "0x" as Hex };
    }
  });
  return encodeFunctionResult({ abi: multicall3Abi, functionName: "aggregate3", result });
}

interface Sent {
  from: Address;
  to: Address;
  data: Hex;
  applied?: boolean;
  /** The items a confirmed mint made. */
  minted?: { id: number; owner: Address }[];
}
const sent = new Map<Hex, Sent>();
const nameOf = (tx: Sent) =>
  decodeFunctionData({ abi: deployed.changes, data: tx.data }).functionName;
const goesThrough = (name: string) => chain.only !== null && chain.only !== name;
let count = 0;

/** Waits until the test has decided. */
async function decided<T>(read: () => T | null): Promise<T> {
  for (;;) {
    const value = read();
    if (value !== null) return value;
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** The wallet receives a request. */
async function send(tx: Sent): Promise<Hex> {
  const { functionName, args } = decodeFunctionData({ abi: deployed.changes, data: tx.data });
  chain.requests.push({ to: tx.to, name: functionName, args });
  const choice = await decided(() => (goesThrough(functionName) ? "send" : chain.choice));
  if (choice === "cancel") throw Object.assign(new Error("User rejected"), { code: 4001 });
  if (choice === "refuse") revert();
  const hash = pad(toHex(++count), { size: 32 });
  sent.set(hash, { ...tx });
  return hash;
}

/** The wallet is asked to sign. */
async function sign(): Promise<Hex> {
  chain.signatures++;
  const choice = await decided(() => chain.signing);
  if (choice === "cancel") throw Object.assign(new Error("User rejected"), { code: 4001 });
  return SIGNATURE;
}

function change(id: bigint, to: Partial<Item>) {
  chain.items[Number(id)] = { ...chain.items[Number(id)], ...to };
}

/** Makes a confirmed request true for every later read. */
function apply(tx: Sent) {
  const { functionName, args } = decodeFunctionData({ abi: deployed.changes, data: tx.data });
  switch (functionName) {
    case "mint":
    case "batchMint": {
      const owners = functionName === "mint" ? [args[0]] : args[0];
      const last = Math.max(0, ...Object.keys(chain.items).map(Number));
      tx.minted = owners.map((owner, i) => ({ id: last + 1 + i, owner }));
      for (const { id, owner } of tx.minted)
        chain.items[id] = { owner: getAddress(owner), state: AssetState.MINTED };
      return;
    }
    case "bindTag":
      return change(args[0], { state: AssetState.BOUND, tag: args[1] });
    case "batchBind":
      return args[0].forEach((id, i) => change(id, { state: AssetState.BOUND, tag: args[1][i] }));
    case "activate":
      return change(args[0], { state: AssetState.ACTIVATED });
    case "batchActivate":
      return args[0].forEach((id) => change(id, { state: AssetState.ACTIVATED }));
    case "claim":
      return change(args[0], { state: AssetState.CLAIMED, owner: args[1] });
    case "transferAsset":
      return change(args[0], { owner: args[1] });
    case "flag":
      return change(args[0], { state: AssetState.FLAGGED });
    case "approveResolve": {
      const approvals = (chain.items[Number(args[0])].approvals ?? 0) + 1;
      return change(args[0], { approvals, recipient: args[1] });
    }
    case "resolve":
      return change(args[0], { state: AssetState.CLAIMED, owner: args[1], approvals: 0 });
    case "recycle":
      return change(args[0], { state: AssetState.RECYCLED });
  }
  const [wallet, id] = args;
  const before = holding(wallet);
  const key = Object.keys(chain.wallets).find((w) => same(w, wallet)) ?? wallet;
  if (functionName === "grantIdentity" || functionName === "revokeIdentity") {
    const others = (before.badges ?? []).filter((b) => b !== Number(id));
    const badges = functionName === "grantIdentity" ? [...others, Number(id)] : others;
    chain.wallets[key] = { ...before, badges };
    return;
  }
  const cap = (Object.keys(CapabilityIds) as CapabilityKey[]).find((k) => CapabilityIds[k] === id)!;
  const held = Number(copies(wallet, id)) + (functionName === "grantCapability" ? 1 : -1);
  chain.wallets[key] = { ...before, capabilities: { ...before.capabilities, [cap]: held } };
}

/** What the item contract writes down about a mint. */
function mintLogs(hash: Hex, minted: NonNullable<Sent["minted"]>) {
  const entries = minted.flatMap(({ id, owner }) => {
    const [token, to] = [pad(toHex(id)), pad(owner)];
    return [
      {
        topics: [toEventSelector("Transfer(address,address,uint256)"), zeroHash, to, token],
        data: "0x",
      },
      {
        topics: [toEventSelector("AssetMinted(uint256,address,bytes32)"), token, to],
        data: zeroHash,
      },
    ];
  });
  return entries.map((entry, i) => ({
    ...entry,
    address: at.TAGITCore,
    blockHash: hash,
    blockNumber: "0x1",
    transactionHash: hash,
    transactionIndex: "0x0",
    logIndex: toHex(i),
    removed: false,
  }));
}

async function receipt(hash: Hex) {
  const verdict = await decided(() => {
    const tx = sent.get(hash);
    return tx && goesThrough(nameOf(tx)) ? "confirm" : chain.verdict;
  });
  if (verdict === "lost") throw new Error("the provider is down");
  const tx = sent.get(hash);
  // Sent by an earlier test: it must not change this one.
  if (!tx) return null;
  if (verdict === "confirm" && !tx.applied) {
    apply(tx);
    tx.applied = true;
  }
  return {
    transactionHash: hash,
    status: verdict === "confirm" ? "0x1" : "0x0",
    from: tx.from,
    to: tx.to,
    blockHash: hash,
    blockNumber: "0x1",
    transactionIndex: "0x0",
    logs: verdict === "confirm" ? mintLogs(hash, tx.minted ?? []) : [],
  };
}

function transaction(hash: Hex) {
  const { from, to, data } = sent.get(hash)!;
  const mined = { blockHash: hash, blockNumber: "0x1", transactionIndex: "0x0" };
  const fees = { type: "0x2", gas: "0x5208", maxFeePerGas: "0x1", maxPriorityFeePerGas: "0x1" };
  return { hash, from, to, input: data, nonce: "0x1", value: "0x0", ...mined, ...fees };
}

/** wagmi's mock wallet, which would pass a request on to the real Base Sepolia. */
function walletOf(account: Address): ReturnType<typeof mock> {
  const create = mock({ accounts: [account] });
  const own = ["eth_chainId", "eth_requestAccounts", "wallet_switchEthereumChain"];
  return ((config: Parameters<typeof create>[0]) => {
    const connector = create(config);
    return {
      ...connector,
      async getProvider(params?: { chainId?: number }) {
        const provider = await connector.getProvider(params);
        const request = async (req: { method: string; params?: unknown }) => {
          if (req.method === "eth_accounts") return [account];
          if (req.method === "eth_sendTransaction") return send((req.params as [Sent])[0]);
          if (req.method === "personal_sign") return sign();
          if (!own.includes(req.method)) throw new Error(`not faked: ${req.method}`);
          return provider.request(req as Parameters<typeof provider.request>[0]);
        };
        return { ...provider, request };
      },
    };
  }) as ReturnType<typeof mock>;
}

/** A console connected to that chain; `wallet` is the connected wallet, if any. */
export async function onFakeChain(wallet?: Address) {
  const connector = walletOf(wallet ?? "0x00000000000000000000000000000000000000ff");
  const config = createConfig({
    chains: [baseSepolia],
    connectors: [connector],
    // With storage, WagmiProvider drops the connection made below when it mounts.
    storage: null,
    transports: {
      [baseSepolia.id]: custom(
        {
          async request({ method, params }: { method: string; params?: unknown }) {
            if (chain.silent) return new Promise(() => {});
            if (method === "eth_chainId") return "0x14a34";
            if (method === "eth_blockNumber") return "0x1";
            if (method === "eth_getLogs") return [];
            if (method === "eth_getTransactionReceipt") return receipt((params as [Hex])[0]);
            if (method === "eth_getTransactionByHash") return transaction((params as [Hex])[0]);
            if (method !== "eth_call") throw new Error(`not faked: ${method}`);
            const [{ to, data }] = params as [{ to: Address; data: Hex }];
            return answer(to, data);
          },
        },
        { retryCount: 0 },
      ),
    },
  });
  if (wallet) await connect(config, { connector: config.connectors[0] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Console({ children }: { children: ReactNode }) {
    return (
      <WagmiProvider config={config} reconnectOnMount={false}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </WagmiProvider>
    );
  };
}
