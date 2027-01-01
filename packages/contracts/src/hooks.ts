import {
  useReadContract,
  useReadContracts,
  useWriteContract,
  useWaitForTransactionReceipt,
  useWalletClient,
  useChainId,
  usePublicClient,
} from "wagmi";
import { useMemo, useState, useEffect } from "react";
import { keccak256, toBytes, encodePacked, toHex } from "viem";
import { getContractsForChain } from "./addresses";

/**
 * Gas fee overrides for Arbitrum Sepolia (chain 421614).
 * Arbitrum's node validates gas prices even during eth_call simulation,
 * so we must pass explicit maxFeePerGas to avoid "maxFeePerGas < baseFee"
 * errors. 0.5 gwei gives 25x headroom over typical 0.02 gwei baseFee.
 */
const ARB_SEPOLIA_GAS = {
  maxFeePerGas: 500_000_000n, // 0.5 gwei
  maxPriorityFeePerGas: 10_000_000n, // 0.01 gwei
} as const;

function gasFor(chainId: number) {
  return chainId === 421614 ? ARB_SEPOLIA_GAS : {};
}
import {
  TAGITCoreABI,
  AssetState,
  AssetStateNames,
  type Asset,
  type AssetStateType,
} from "./abis/TAGITCore";
import {
  challengeResponseForToken,
  computeBatchBindDigest,
  parseAssetMintedTokenIds,
} from "./batch-utils";
import {
  TAGITAccessABI,
  Capabilities,
  CapabilityNames,
  type CapabilityHash,
} from "./abis/TAGITAccess";
import {
  IdentityBadgeABI,
  BadgeIds,
  BadgeIdList,
  BadgeIdNames,
  type BadgeId,
} from "./abis/IdentityBadge";
import {
  CapabilityBadgeABI,
  CapabilityIds,
  CapabilityIdNames,
  CapabilityIdList,
  CapabilityHashes,
  type CapabilityId,
} from "./abis/CapabilityBadge";

// ============================================================================
// TAGITCore Read Hooks
// ============================================================================

/**
 * Fetches asset data by token ID
 * Contract returns: (address assetOwner, uint64 timestamp, State state, uint8 flags, uint16 reserved)
 * @param tokenId - The asset token ID
 * @returns Asset data with loading and error states
 */
export function useAsset(tokenId: bigint) {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const result = useReadContract({
    address: contracts.TAGITCore,
    abi: TAGITCoreABI,
    functionName: "getAsset",
    args: [tokenId],
    chainId,
  });

  // Contract returns multiple values as an array: [owner, timestamp, state, flags, reserved]
  const data = result.data as readonly [`0x${string}`, bigint, number, number, number] | undefined;

  const asset: Asset | undefined = data
    ? {
        owner: data[0],
        timestamp: data[1],
        state: data[2] as AssetStateType,
        flags: data[3],
        reserved: data[4],
      }
    : undefined;

  return {
    asset,
    isLoading: result.isLoading,
    error: result.error,
    refetch: result.refetch,
  };
}

/**
 * Fetches asset state by token ID with human-readable state name
 * Uses getAsset since there's no separate getState function
 * @param tokenId - The asset token ID
 * @returns State value and name with loading and error states
 */
export function useAssetState(tokenId: bigint) {
  const { asset, isLoading, error, refetch } = useAsset(tokenId);

  const state = asset?.state;
  const stateName = state !== undefined ? AssetStateNames[state] : undefined;

  return {
    state,
    stateName,
    isLoading,
    error,
    refetch,
  };
}

export function useAssetOwner(assetId: bigint) {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  return useReadContract({
    address: contracts.TAGITCore,
    abi: TAGITCoreABI,
    functionName: "ownerOf",
    args: [assetId],
    chainId,
  });
}

export function useTotalSupply() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  return useReadContract({
    address: contracts.TAGITCore,
    abi: TAGITCoreABI,
    functionName: "totalSupply",
    chainId,
  });
}

export function useContractName() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  return useReadContract({
    address: contracts.TAGITCore,
    abi: TAGITCoreABI,
    functionName: "name",
    chainId,
  });
}

export function useContractSymbol() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  return useReadContract({
    address: contracts.TAGITCore,
    abi: TAGITCoreABI,
    functionName: "symbol",
    chainId,
  });
}

/**
 * Get the tag hash bound to a token
 * @param tokenId - The token ID
 */
export function useTagByToken(tokenId: bigint) {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  return useReadContract({
    address: contracts.TAGITCore,
    abi: TAGITCoreABI,
    functionName: "getTagByToken",
    args: [tokenId],
    chainId,
  });
}

/**
 * Get the token ID for a given tag hash
 * @param tagHash - The tag hash (keccak256 of NFC UID)
 */
export function useTokenByTag(tagHash: `0x${string}`) {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  return useReadContract({
    address: contracts.TAGITCore,
    abi: TAGITCoreABI,
    functionName: "getTokenByTag",
    args: [tagHash],
    chainId,
  });
}

/**
 * Fetches all assets with pagination support
 * Uses batch contract reads for efficiency
 * @param options.page - Page number (0-indexed)
 * @param options.pageSize - Items per page (default: 25)
 * @param options.refetchInterval - Auto-refresh interval in ms (default: 0 = disabled)
 */
export function useAllAssets(options?: {
  page?: number;
  pageSize?: number;
  refetchInterval?: number;
}) {
  const chainId = useChainId();
  const chainContracts = getContractsForChain(chainId);

  const page = options?.page ?? 0;
  const pageSize = options?.pageSize ?? 25;
  const refetchInterval = options?.refetchInterval ?? 0;

  // First get total supply to know how many assets exist
  const {
    data: totalSupply,
    isLoading: supplyLoading,
    error: supplyError,
  } = useReadContract({
    address: chainContracts.TAGITCore,
    abi: TAGITCoreABI,
    functionName: "totalSupply",
    chainId,
    query: {
      refetchInterval: refetchInterval > 0 ? refetchInterval : undefined,
    },
  });

  const total = totalSupply ? Number(totalSupply) : 0;
  const totalPages = Math.ceil(total / pageSize);

  // Calculate which tokenIds to fetch for this page
  // Token IDs start at 1, not 0
  const startId = page * pageSize + 1;
  const endId = Math.min(startId + pageSize - 1, total);

  // Build array of contract calls for batch fetching. Memoized: wagmi hashes
  // this array into the query key on every render, and consumers feed the
  // derived `assets` into useReactTable, which re-renders whenever `data`
  // changes identity — under React 19 an always-new array became an
  // infinite synchronous render loop (admin /resolve froze on navigation).
  const coreAddress = chainContracts.TAGITCore as `0x${string}`;
  const contracts = useMemo(
    () =>
      total > 0 && startId <= total
        ? Array.from({ length: endId - startId + 1 }, (_, i) => ({
            address: coreAddress,
            abi: TAGITCoreABI,
            functionName: "getAsset" as const,
            args: [BigInt(startId + i)],
            chainId,
          }))
        : [],
    [total, startId, endId, coreAddress, chainId],
  );

  // Batch fetch all assets for this page
  const {
    data: assetsData,
    isLoading: assetsLoading,
    error: assetsError,
    refetch,
  } = useReadContracts({
    contracts,
    query: {
      enabled: total > 0 && !supplyLoading,
      refetchInterval: refetchInterval > 0 ? refetchInterval : undefined,
    },
  });

  // Transform raw contract data into typed Asset objects (stable identity
  // while `assetsData` is unchanged — see the note on `contracts` above).
  // Contract returns: [owner, timestamp, state, flags, reserved]
  const assets = useMemo<(Asset & { tokenId: bigint })[]>(
    () =>
      (assetsData ?? [])
        .map((result, index) => {
          if (result.status === "success" && result.result) {
            const data = result.result as readonly [`0x${string}`, bigint, number, number, number];
            return {
              tokenId: BigInt(startId + index),
              owner: data[0],
              timestamp: data[1],
              state: data[2] as AssetStateType,
              flags: data[3],
              reserved: data[4],
            };
          }
          return null;
        })
        .filter((asset): asset is Asset & { tokenId: bigint } => asset !== null),
    [assetsData, startId],
  );

  return {
    assets,
    totalSupply: total,
    page,
    pageSize,
    totalPages,
    hasNextPage: page < totalPages - 1,
    hasPrevPage: page > 0,
    isLoading: supplyLoading || assetsLoading,
    error: supplyError || assetsError,
    refetch,
  };
}

/**
 * Fetches assets filtered by state
 * @param state - The asset state to filter by
 * @param options.pageSize - Max items to return
 */
export function useAssetsByState(
  state: AssetStateType,
  options?: { pageSize?: number; refetchInterval?: number },
) {
  const pageSize = options?.pageSize ?? 50;
  const refetchInterval = options?.refetchInterval ?? 0;

  // Get all assets (up to pageSize * 2 to have buffer for filtering)
  const { assets, totalSupply, isLoading, error, refetch } = useAllAssets({
    pageSize: pageSize * 2,
    refetchInterval,
  });

  // Filter by state client-side (memoized so table consumers get a stable `data`)
  const filteredAssets = useMemo(
    () => assets.filter((asset) => asset.state === state).slice(0, pageSize),
    [assets, state, pageSize],
  );

  return {
    assets: filteredAssets,
    totalSupply,
    isLoading,
    error,
    refetch,
  };
}

/**
 * Fetches flagged assets (state === FLAGGED)
 * Convenience wrapper for useAssetsByState
 * @param options.pageSize - Max items to return (default: 50)
 * @param options.refetchInterval - Auto-refresh interval in ms
 */
export function useFlaggedAssets(options?: { pageSize?: number; refetchInterval?: number }) {
  return useAssetsByState(AssetState.FLAGGED as AssetStateType, options);
}

// ============================================================================
// TAGITCore Write Hooks
// ============================================================================

export function useMint() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError, receipt } = useChainAnswer(hash);

  // Extract tokenId from Transfer event in receipt
  const tokenId = useMemo(() => {
    if (!receipt?.logs) return null;
    const transferTopic = keccak256(toBytes("Transfer(address,address,uint256)"));
    for (const log of receipt.logs) {
      if (log.topics[0] === transferTopic && log.topics[3]) {
        return BigInt(log.topics[3]);
      }
    }
    return null;
  }, [receipt]);

  const mint = (to: `0x${string}`, metadataURI: string) => {
    const metadataHash = keccak256(toBytes(metadataURI));
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "mint",
      args: [to, metadataHash],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { mint, hash, isPending, isConfirming, isSuccess, error, tokenId };
}

export function useBindTag() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const {
    writeContract,
    data: hash,
    isPending: isSending,
    error: walletError,
    reset,
  } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);
  const { data: walletClient } = useWalletClient();
  const { isSigning, signatureError, askToSign } = useSignature();

  const bindTag = async (tokenId: bigint, tagHash: `0x${string}`) => {
    if (!walletClient) return;

    const challengeResponse = toHex(toBytes(`challenge${tokenId.toString()}`));
    const messageHash = keccak256(
      encodePacked(["uint256", "bytes32", "bytes"], [tokenId, tagHash, challengeResponse]),
    );
    // Forgets how the last try ended: the signature starts a new one.
    reset();
    const oracleSignature = await askToSign(() =>
      walletClient.signMessage({
        message: { raw: toBytes(messageHash) },
      }),
    );
    if (!oracleSignature) return;

    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "bindTag",
      args: [tokenId, tagHash, challengeResponse, oracleSignature],
      chainId,
      ...gasFor(chainId),
    });
  };

  const isPending = isSigning || isSending;
  const error = signatureError ?? walletError ?? chainError;
  return { bindTag, hash, isPending, isConfirming, isSuccess, error };
}

export function useActivate() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const activate = (tokenId: bigint) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "activate",
      args: [tokenId],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { activate, hash, isPending, isConfirming, isSuccess, error };
}

// ============================================================================
// TAGITCore Batch Lifecycle Hooks — Assembly Line bulk chip-programming
// ============================================================================

/**
 * Batch-mint Digital Twin NFTs for multiple recipients in one transaction.
 * Used by the admin "Assembly Line" bulk chip-programming flow to mint an
 * entire production run before binding tags. Capped at MAX_BATCH_SIZE (100)
 * on-chain — see ./batch-utils.
 * @returns tokenIds recovered from AssetMinted logs once the receipt lands
 *   (see parseAssetMintedTokenIds in ./batch-utils)
 */
export function useBatchMint() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError, receipt, checkAgain } = useChainAnswer(hash);

  const tokenIds = useMemo(() => parseAssetMintedTokenIds(receipt?.logs), [receipt]);

  const batchMint = (recipients: `0x${string}`[], metadata: `0x${string}`[]) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "batchMint",
      args: [recipients, metadata],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return {
    batchMint,
    hash,
    isPending,
    isConfirming,
    isSuccess,
    error,
    tokenIds,
    receipt,
    checkAgain,
  };
}

/**
 * Batch-bind NFC tags to multiple minted assets with a single oracle
 * attestation. Mirrors useBindTag()'s self-signing pattern — the operator
 * wallet IS trustedOracle+BINDER in the admin context — but signs ONE digest
 * covering the whole batch instead of one signature per tag. See
 * computeBatchBindDigest() in ./batch-utils for the exact digest math, which
 * mirrors TAGITCore.batchBind() (src/core/TAGITCore.sol in tagit-contracts).
 * @param tokenIds - Token IDs to bind (each must be in MINTED state)
 * @param tagHashes - keccak256(uid) for each tag, same order as tokenIds
 */
export function useBatchBind() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const {
    writeContract,
    data: hash,
    isPending: isSending,
    error: walletError,
    reset,
  } = useWriteContract();
  const { isConfirming, isSuccess, chainError, checkAgain } = useChainAnswer(hash);
  const { data: walletClient } = useWalletClient();
  const { isSigning, signatureError, askToSign } = useSignature();

  const batchBind = async (tokenIds: bigint[], tagHashes: `0x${string}`[]) => {
    if (!walletClient) return;

    const challengeResponses = tokenIds.map((tokenId) => challengeResponseForToken(tokenId));
    const digest = computeBatchBindDigest({
      chainId,
      contractAddress: contracts.TAGITCore,
      tokenIds,
      tagHashes,
      challengeResponses,
    });
    // Forgets how the last try ended: the signature starts a new one.
    reset();
    const oracleSignature = await askToSign(() =>
      walletClient.signMessage({
        message: { raw: toBytes(digest) },
      }),
    );
    if (!oracleSignature) return;

    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "batchBind",
      args: [tokenIds, tagHashes, challengeResponses, oracleSignature],
      chainId,
      ...gasFor(chainId),
    });
  };

  const isPending = isSigning || isSending;
  const error = signatureError ?? walletError ?? chainError;
  return { batchBind, hash, isPending, isConfirming, isSuccess, error, checkAgain };
}

/**
 * Batch-activate multiple bound assets after QA approval of a production run.
 * @param tokenIds - Token IDs to activate (each must be in BOUND state)
 */
export function useBatchActivate() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError, checkAgain } = useChainAnswer(hash);

  const batchActivate = (tokenIds: bigint[]) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "batchActivate",
      args: [tokenIds],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { batchActivate, hash, isPending, isConfirming, isSuccess, error, checkAgain };
}

/**
 * Batch-flag multiple assets in one transaction (product recall).
 * @param tokenIds - Token IDs to flag (each must be BOUND, ACTIVATED, or CLAIMED)
 */
export function useBatchFlag() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const batchFlag = (tokenIds: bigint[]) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "batchFlag",
      args: [tokenIds],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { batchFlag, hash, isPending, isConfirming, isSuccess, error };
}

/**
 * Claim an activated asset and transfer to new owner
 * @param tokenId - The asset token ID
 * @param newOwner - The address of the new owner
 */
export function useClaim() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const claim = (tokenId: bigint, newOwner: `0x${string}`) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "claim",
      args: [tokenId, newOwner],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { claim, hash, isPending, isConfirming, isSuccess, error };
}

/**
 * Flag a claimed asset as lost/stolen/recall
 * @param tokenId - The asset token ID to flag
 */
export function useFlag() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const flag = (tokenId: bigint) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "flag",
      args: [tokenId],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { flag, hash, isPending, isConfirming, isSuccess, error };
}

/**
 * Approve resolution of a flagged asset (quorum step)
 * Must be called before resolve() can execute.
 * @param tokenId - The asset token ID
 * @param newOwner - The proposed rightful owner
 */
export function useApproveResolve() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const approveResolve = (tokenId: bigint, newOwner: `0x${string}`) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "approveResolve",
      args: [tokenId, newOwner],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { approveResolve, hash, isPending, isConfirming, isSuccess, error };
}

/**
 * Resolve a flagged asset and transfer to rightful owner
 * Requires quorum approval via approveResolve() first.
 * @param tokenId - The asset token ID
 * @param newOwner - The address of the rightful owner
 */
export function useResolve() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const resolve = (tokenId: bigint, newOwner: `0x${string}`) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "resolve",
      args: [tokenId, newOwner],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { resolve, hash, isPending, isConfirming, isSuccess, error };
}

/**
 * Read the current resolve-approval quorum status for a flagged asset.
 * Used to drive the multi-signer resolve UI: how many of the required
 * approvals have been collected, the recipient locked in by the first
 * approver, and whether the quorum threshold has been met.
 * @param tokenId - The asset token ID
 */
export function useResolveApprovalStatus(tokenId: bigint) {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const result = useReadContract({
    address: contracts.TAGITCore,
    abi: TAGITCoreABI,
    functionName: "getResolveApprovalStatus",
    args: [tokenId],
    chainId,
  });

  const data = result.data as readonly [bigint, `0x${string}`, boolean] | undefined;

  return {
    approvalCount: data ? data[0] : undefined,
    recipient: data ? data[1] : undefined,
    quorumReached: data ? data[2] : false,
    isLoading: result.isLoading,
    error: result.error,
    refetch: result.refetch,
  };
}

/**
 * Read the ordered list of addresses that have cast resolve approvals for a token,
 * from ResolveApproved event logs. Lets the UI attribute approval #1 to a known
 * agent (e.g. the autonomous Recovery Resolver Agent). Best-effort: returns [] if
 * the RPC rejects the log range.
 * @param tokenId - The asset token ID
 */
export function useResolveApprovers(tokenId: bigint) {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);
  const publicClient = usePublicClient({ chainId });
  const [approvers, setApprovers] = useState<`0x${string}`[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!publicClient || tokenId === undefined) return;
    setIsLoading(true);
    (async () => {
      try {
        const latest = await publicClient.getBlockNumber();
        const span = 50_000n;
        const fromBlock = latest > span ? latest - span : 0n;
        const logs = await publicClient.getLogs({
          address: contracts.TAGITCore,
          event: {
            type: "event",
            name: "ResolveApproved",
            inputs: [
              { indexed: true, name: "tokenId", type: "uint256" },
              { indexed: true, name: "approver", type: "address" },
              { indexed: false, name: "approvalCount", type: "uint256" },
            ],
          },
          args: { tokenId },
          fromBlock,
          toBlock: "latest",
        });
        if (!cancelled) {
          const ordered = logs
            .map((l) => (l as unknown as { args: { approver: `0x${string}` } }).args.approver)
            .filter((a): a is `0x${string}` => !!a);
          setApprovers(ordered);
        }
      } catch {
        if (!cancelled) setApprovers([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [publicClient, contracts.TAGITCore, tokenId]);

  return { approvers, isLoading };
}

export function useRecycle() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const recycle = (tokenId: bigint) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "recycle",
      args: [tokenId],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { recycle, hash, isPending, isConfirming, isSuccess, error };
}

/**
 * Secondary-market resale: transfer a CLAIMED asset to a new owner (state stays
 * CLAIMED). Owner-gated by the contract — the connected wallet must be the
 * current asset owner. The only sanctioned consumer-to-consumer transfer path.
 */
export function useTransferAsset() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const transferAsset = (tokenId: bigint, to: `0x${string}`) => {
    writeContract({
      address: contracts.TAGITCore,
      abi: TAGITCoreABI,
      functionName: "transferAsset",
      args: [tokenId, to],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { transferAsset, hash, isPending, isConfirming, isSuccess, error };
}

// ============================================================================
// TAGITAccess Hooks
// ============================================================================

/**
 * Checks if an address has a specific capability
 * @param address - The address to check
 * @param capability - The capability hash (use Capabilities.MINTER, etc.)
 */
export function useCapabilityGate(address: `0x${string}` | undefined, capability: CapabilityHash) {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const result = useReadContract({
    address: contracts.TAGITAccess,
    abi: TAGITAccessABI,
    functionName: "hasCapability",
    // Capability IDs are uint256 on-chain; the Capabilities constants are keccak
    // hashes (0x… hex), so coerce to bigint for correct uint256 encoding.
    args: address ? [address, BigInt(capability)] : undefined,
    chainId,
    query: {
      enabled: !!address,
    },
  });

  return {
    hasCapability: result.data === true,
    isLoading: result.isLoading,
    error: result.error,
    refetch: result.refetch,
  };
}

/**
 * Gets all capabilities for an address, out of the ones in CapabilityIdList.
 *
 * The contract cannot list them, so each one is asked about. One missing answer
 * fails the whole read: a shorter list would pass for the full one.
 * @param address - The address to check
 * @returns `copies` says how often each capability was granted. A revoke takes
 *   back one, so a wallet with two keeps the capability after it.
 */
export function useCapabilities(address: `0x${string}` | undefined) {
  const chainId = useChainId();
  const { TAGITAccess, CapabilityBadge } = getContractsForChain(chainId);

  // Memoized for the reason given in useAllAssets.
  const contracts = useMemo(
    () =>
      address
        ? [
            ...CapabilityIdList.map(({ id }) => ({
              address: TAGITAccess,
              abi: TAGITAccessABI,
              functionName: "hasCapability" as const,
              args: [address, id] as const,
              chainId,
            })),
            ...CapabilityIdList.map(({ id }) => ({
              address: CapabilityBadge,
              abi: CapabilityBadgeABI,
              functionName: "balanceOf" as const,
              args: [address, id] as const,
              chainId,
            })),
          ]
        : [],
    [address, TAGITAccess, CapabilityBadge, chainId],
  );

  const result = useReadContracts({
    allowFailure: false,
    contracts,
    query: {
      enabled: !!address,
    },
  });

  // After a failed refetch `data` still holds the previous answers.
  const answers = result.error ? undefined : result.data;
  const { capabilities, copies } = useMemo(
    () => ({
      capabilities: CapabilityIdList.filter((_, i) => answers?.[i] === true).map(
        ({ hash }): `0x${string}` => hash,
      ),
      copies: Object.fromEntries(
        CapabilityIdList.map(({ hash }, i) => [
          hash,
          Number(answers?.[CapabilityIdList.length + i] ?? 0),
        ]),
      ) as Record<`0x${string}`, number>,
    }),
    [answers],
  );

  return {
    capabilities,
    copies,
    // isPending, unlike isLoading, stays true while the browser is offline.
    isLoading: !!address && result.isPending,
    error: result.error,
    refetch: result.refetch,
  };
}

/**
 * What the chain made of a request after the wallet sent it. The error from
 * `useWriteContract` covers only the sending: a request that the contract then
 * refuses comes back here, and the caller has to be told.
 *
 * `checkAgain` is for an answer that could not be read. It only reads: nothing is
 * sent a second time.
 */
function useChainAnswer(hash: `0x${string}` | undefined) {
  // Read here, not passed in as a number: an app may allow only the networks
  // it registers, and the demo app does.
  const chainId = useChainId();
  const {
    isPending,
    isSuccess,
    error,
    data: receipt,
    refetch,
  } = useWaitForTransactionReceipt({
    hash,
    chainId,
    confirmations: 1,
    pollingInterval: 4_000,
    // The answer is final. Asking again when staff come back from another tab
    // would turn a refusal back into "confirming" for a while.
    query: { refetchOnWindowFocus: false },
  });
  // isPending, unlike isLoading, stays true while the browser is offline.
  const isConfirming = !!hash && isPending;
  return { isConfirming, isSuccess, chainError: error, receipt, checkAgain: () => void refetch() };
}

/**
 * The signature that binding needs before it can send anything. Staff can cancel
 * that window too, so it counts as waiting for the wallet, and a signature that
 * was not given is reported like any other error.
 */
function useSignature() {
  const [isSigning, setIsSigning] = useState(false);
  const [signatureError, setSignatureError] = useState<Error | null>(null);

  const askToSign = async (sign: () => Promise<`0x${string}`>) => {
    setIsSigning(true);
    setSignatureError(null);
    try {
      return await sign();
    } catch (error) {
      setSignatureError(error as Error);
      return null;
    } finally {
      setIsSigning(false);
    }
  };

  return { isSigning, signatureError, askToSign };
}

export function useGrantCapability() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const grantCapability = (user: `0x${string}`, capabilityId: CapabilityId) => {
    writeContract({
      address: contracts.CapabilityBadge,
      abi: CapabilityBadgeABI,
      functionName: "grantCapability",
      args: [user, BigInt(capabilityId)],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { grantCapability, hash, isPending, isConfirming, isSuccess, error };
}

export function useRevokeCapability() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const revokeCapability = (user: `0x${string}`, capabilityId: CapabilityId) => {
    writeContract({
      address: contracts.CapabilityBadge,
      abi: CapabilityBadgeABI,
      functionName: "revokeCapability",
      args: [user, BigInt(capabilityId)],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { revokeCapability, hash, isPending, isConfirming, isSuccess, error };
}

// ============================================================================
// IdentityBadge Hooks
// ============================================================================

/**
 * Checks if an address has a specific badge
 * @param address - The address to check
 * @param badgeId - The badge ID to check (use BadgeIds.KYC_L1, etc.)
 * @returns hasBadge boolean with loading state
 */
export function useBadgeCheck(address: `0x${string}` | undefined, badgeId: number) {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const result = useReadContract({
    address: contracts.IdentityBadge,
    abi: IdentityBadgeABI,
    functionName: "hasIdentity",
    args: address ? [address, BigInt(badgeId)] : undefined,
    chainId,
    query: {
      enabled: !!address,
    },
  });

  // After a failed refetch `data` still holds the previous answer.
  const held = result.error ? undefined : result.data;

  return {
    hasBadge: held === true,
    // A wallet holds a badge once or not at all.
    balance: held === undefined ? undefined : held ? 1n : 0n,
    // isPending, unlike isLoading, stays true while the browser is offline.
    isLoading: !!address && result.isPending,
    error: result.error,
    refetch: result.refetch,
  };
}

/**
 * Gets all badges for an address, out of the ones in BadgeIds.
 *
 * The contract cannot list them, so each one is asked about. One missing answer
 * fails the whole read: a shorter list would pass for the full one.
 * @param address - The address to check
 */
export function useBadges(address: `0x${string}` | undefined) {
  const chainId = useChainId();
  const { IdentityBadge } = getContractsForChain(chainId);

  // Memoized for the reason given in useAllAssets.
  const contracts = useMemo(
    () =>
      address
        ? BadgeIdList.map(({ id }) => ({
            address: IdentityBadge,
            abi: IdentityBadgeABI,
            functionName: "hasIdentity" as const,
            args: [address, BigInt(id)] as const,
            chainId,
          }))
        : [],
    [address, IdentityBadge, chainId],
  );

  const result = useReadContracts({
    allowFailure: false,
    contracts,
    query: {
      enabled: !!address,
    },
  });

  // After a failed refetch `data` still holds the previous answers.
  const answers = result.error ? undefined : result.data;
  const { badges, badgeIds } = useMemo(() => {
    const held = BadgeIdList.filter((_, i) => answers?.[i] === true);
    return { badges: held.map(({ id, name }) => ({ id, name })), badgeIds: held.map((b) => b.id) };
  }, [answers]);

  return {
    badges,
    badgeIds,
    // isPending, unlike isLoading, stays true while the browser is offline.
    isLoading: !!address && result.isPending,
    error: result.error,
    refetch: result.refetch,
  };
}

export function useGrantBadge() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const grantBadge = (to: `0x${string}`, badgeId: number) => {
    writeContract({
      address: contracts.IdentityBadge,
      abi: IdentityBadgeABI,
      functionName: "grantIdentity",
      args: [to, BigInt(badgeId)],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { grantBadge, hash, isPending, isConfirming, isSuccess, error };
}

export function useRevokeBadge() {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const { writeContract, data: hash, isPending, error: walletError } = useWriteContract();
  const { isConfirming, isSuccess, chainError } = useChainAnswer(hash);

  const revokeBadge = (from: `0x${string}`, badgeId: number) => {
    writeContract({
      address: contracts.IdentityBadge,
      abi: IdentityBadgeABI,
      functionName: "revokeIdentity",
      args: [from, BigInt(badgeId)],
      chainId,
      ...gasFor(chainId),
    });
  };

  const error = walletError ?? chainError;
  return { revokeBadge, hash, isPending, isConfirming, isSuccess, error };
}

// ============================================================================
// CapabilityBadge Hooks
// ============================================================================

export function useCapabilityBadgeBalance(
  address: `0x${string}` | undefined,
  capabilityId: number,
) {
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  return useReadContract({
    address: contracts.CapabilityBadge,
    abi: CapabilityBadgeABI,
    functionName: "balanceOf",
    args: address ? [address, BigInt(capabilityId)] : undefined,
    chainId,
    query: {
      enabled: !!address,
    },
  });
}

// Re-export types and constants for convenience
export {
  AssetState,
  AssetStateNames,
  Capabilities,
  CapabilityNames,
  BadgeIds,
  BadgeIdNames,
  CapabilityIds,
  CapabilityIdNames,
  CapabilityIdList,
  CapabilityHashes,
};
export type { Asset, AssetStateType, CapabilityHash, BadgeId, CapabilityId };
