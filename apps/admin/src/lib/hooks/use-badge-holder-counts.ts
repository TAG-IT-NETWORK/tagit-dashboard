"use client";

import { useChainId, useReadContracts } from "wagmi";
import { getContractsForChain } from "@tagit/contracts";
import { IdentityBadgeABI, BadgeIds } from "@tagit/contracts";
import { CapabilityBadgeABI, CapabilityIds } from "@tagit/contracts";
import type { BadgeId, CapabilityId } from "@tagit/contracts";

// Known addresses that may hold badges or capabilities on any chain.
// These are the wallets to probe when counting holders.
const KNOWN_HOLDERS = [
  "0x458B4d0c3a55006965Fd13D6af7B8509De51Cb3D", // deployer
  "0x92C438dd4E806439e422f82d20047c1D168a1154", // TAG IT Network
  "0xd2Af1892FFcDeDE9E91d7780166bac505A2D5fcd", // Resolver 2
  "0xDb8ACD440Ef32a4D23AD685Dd64aC386b0d3d63F", // SAGE wallet
] as const satisfies `0x${string}`[];

const BADGE_ID_LIST: BadgeId[] = [
  BadgeIds.KYC_L1,
  BadgeIds.KYC_L2,
  BadgeIds.KYC_L3,
  BadgeIds.MANUFACTURER,
  BadgeIds.RETAILER,
  BadgeIds.GOV_MIL,
  BadgeIds.LAW_ENFORCEMENT,
];

const CAPABILITY_KEY_LIST = [
  "MINTER",
  "BINDER",
  "ACTIVATOR",
  "CLAIMER",
  "FLAGGER",
  "RESOLVER",
  "RECYCLER",
] as const;

/** How many wallets the counts below look at. */
export const COUNTED_WALLETS = KNOWN_HOLDERS.length;

/** How many wallets hold it, or null when the chain did not say for all of them. */
export type HolderCount = number | null;

/** The sum, or null when any part of it is unknown. */
export function sumHolderCounts(counts: HolderCount[]): HolderCount {
  return counts.reduce<HolderCount>((sum, n) => (sum === null || n === null ? null : sum + n), 0);
}

/**
 * Returns a map of badgeId -> holder count (number of known addresses holding it).
 * The badge contract answers about one wallet and one badge at a time.
 */
export function useBadgeHolderCounts(): {
  counts: Record<BadgeId, HolderCount>;
  isLoading: boolean;
  refetch: () => void;
} {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  // The answers for one badge sit together: all known addresses, then the next badge.
  const calls = BADGE_ID_LIST.flatMap((badgeId) =>
    KNOWN_HOLDERS.map((wallet) => ({
      address: contracts.IdentityBadge,
      abi: IdentityBadgeABI,
      functionName: "hasIdentity" as const,
      args: [wallet, BigInt(badgeId)] as const,
      chainId,
    })),
  );

  const { data, error, isPending, refetch } = useReadContracts({ contracts: calls });

  const counts = {} as Record<BadgeId, HolderCount>;
  BADGE_ID_LIST.forEach((badgeId, i) => {
    const start = i * KNOWN_HOLDERS.length;
    const answers = error ? [] : (data ?? []).slice(start, start + KNOWN_HOLDERS.length);
    const complete =
      answers.length === KNOWN_HOLDERS.length && answers.every((a) => a.status === "success");
    counts[badgeId] = complete ? answers.filter((a) => a.result === true).length : null;
  });

  return { counts, isLoading: isPending, refetch };
}

/**
 * Returns a map of capability key -> holder count (number of known addresses holding >= 1).
 * Uses balanceOfBatch to batch all known addresses into one call per capability.
 */
export function useCapabilityHolderCounts(): {
  counts: Record<string, HolderCount>;
  isLoading: boolean;
  refetch: () => void;
} {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const calls = CAPABILITY_KEY_LIST.map((key) => {
    const capId: CapabilityId = CapabilityIds[key];
    return {
      address: contracts.CapabilityBadge,
      abi: CapabilityBadgeABI,
      functionName: "balanceOfBatch" as const,
      args: [KNOWN_HOLDERS as unknown as `0x${string}`[], KNOWN_HOLDERS.map(() => capId)] as [
        `0x${string}`[],
        bigint[],
      ],
      chainId,
    };
  });

  const { data, error, isPending, refetch } = useReadContracts({ contracts: calls });

  const counts: Record<string, HolderCount> = {};
  CAPABILITY_KEY_LIST.forEach((key, i) => {
    const answer = error ? undefined : data?.[i];
    counts[key] =
      answer?.status === "success" ? answer.result.filter((bal) => bal > 0n).length : null;
  });

  return { counts, isLoading: isPending, refetch };
}
