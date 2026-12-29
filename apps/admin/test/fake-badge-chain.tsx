/**
 * Base Sepolia's badge contracts, as far as reading them goes.
 *
 * The functions below are copied from the deployed contracts, not from
 * `packages/contracts`: a call to anything else is refused, as the real chain
 * refuses it. The console once asked for `getBadges`, which no contract has,
 * and tests that faked the hooks could not notice.
 */
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { connect, createConfig, custom, mock } from "@wagmi/core";
import { WagmiProvider } from "wagmi";
import {
  decodeFunctionData,
  encodeFunctionResult,
  multicall3Abi,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { baseSepolia } from "viem/chains";
import { CapabilityIds, getContractsForChain, type CapabilityKey } from "@tagit/contracts";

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
};

interface Holding {
  badges?: number[];
  /** How many times each capability was granted. */
  capabilities?: Partial<Record<CapabilityKey, number>>;
}

export const chain = {
  wallets: {} as Record<string, Holding>,
  /** Refuse the calls this says yes to: (contract address, function name, arguments). */
  refuse: (_to: string, _name: string, _args: readonly unknown[]): boolean => false,
  /** Never answer. */
  silent: false,
  /** How many contract calls arrived. */
  asked: 0,
  reset() {
    this.asked = 0;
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

/** A console connected to that chain; `wallet` is the connected wallet, if any. */
export async function onFakeChain(wallet?: Address) {
  const connector = mock({ accounts: [wallet ?? "0x00000000000000000000000000000000000000ff"] });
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
