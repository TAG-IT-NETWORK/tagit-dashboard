"use client";

import { useState, useEffect, useCallback } from "react";
import { getAddress } from "viem";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useChainId } from "wagmi";
import {
  useAllAssets,
  useMint,
  useBindTag,
  useActivate,
  useClaim,
  useFlag,
  useApproveResolve,
  useResolve,
  useRecycle,
  useAccount,
  AssetState,
  AssetStateNames,
  getExplorerTxUrl,
  getContractsForChain,
  shortenAddress,
} from "@tagit/contracts";
import { RequestStatus, explainFailure } from "@/components/change-status";
import { ITEM_REQUESTS } from "@/lib/item-requests";

// META-T18: the hardcoded demo-token metadata map (ASSET_METADATA) is GONE.
// Product identity lives in the tagit-services catalog; this console shows
// token ids only. Do not reintroduce hardcoded product names or prices here.

// ---------- Types ----------

interface EventLogEntry {
  id: number;
  message: string;
  timestamp: string;
  txHash?: string;
}

// ---------- State styling ----------

const STATE_LABELS: Record<number, string> = {
  0: "NONE",
  1: "MINTED",
  2: "BOUND",
  3: "ACTIVATED",
  4: "CLAIMED",
  5: "FLAGGED",
  6: "RECYCLED",
};

const STATE_COLORS: Record<number, string> = {
  0: "bg-muted text-muted-foreground border-border",
  1: "bg-info/10 text-info border-info/30",
  2: "bg-highlight/10 text-highlight border-highlight/30",
  3: "bg-success/10 text-success border-success/30",
  4: "bg-warning/10 text-warning border-warning/30",
  5: "bg-destructive/10 text-destructive border-destructive/30",
  6: "bg-muted text-muted-foreground border-border",
};

// Maps state → next action label. Real contract uses individual functions per transition.
const NEXT_ACTION: Record<number, { label: string; action: string }> = {
  [AssetState.MINTED]: { label: "Bind Tag", action: "bind" },
  [AssetState.BOUND]: { label: "Activate", action: "activate" },
  [AssetState.ACTIVATED]: { label: "Claim", action: "claim" },
  [AssetState.CLAIMED]: { label: "Flag", action: "flag" },
  [AssetState.FLAGGED]: { label: "Recycle", action: "recycle" },
};

// ---------- Helpers ----------

function formatTs(ts: bigint) {
  if (ts === 0n) return "--";
  return new Date(Number(ts) * 1000).toLocaleTimeString();
}

// ---------- Component ----------

export default function LifecyclePage() {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const contracts = getContractsForChain(chainId);

  const [events, setEvents] = useState<EventLogEntry[]>([]);
  const [eventId, setEventId] = useState(0);

  // Mint form state
  const [mintMetadataURI, setMintMetadataURI] = useState("");

  // Bind form state
  const [bindTokenId, setBindTokenId] = useState("");
  const [bindTagUID, setBindTagUID] = useState("");

  // Claim form state
  const [claimTokenId, setClaimTokenId] = useState("");
  const [claimAddress, setClaimAddress] = useState("");

  // Fetch all assets with auto-refresh
  const { assets, totalSupply, isLoading, refetch } = useAllAssets({
    pageSize: 50,
    refetchInterval: 5000,
  });

  // Write hooks
  const mintRequest = useMint();
  const {
    mint,
    hash: mintHash,
    isPending: mintPending,
    isConfirming: mintConfirming,
    isSuccess: mintSuccess,
    error: mintError,
    tokenId: mintedTokenId,
  } = mintRequest;
  const bindRequest = useBindTag();
  const {
    bindTag,
    hash: bindHash,
    isPending: bindPending,
    isConfirming: bindConfirming,
    isSuccess: bindSuccess,
    error: bindError,
  } = bindRequest;
  const activateRequest = useActivate();
  const {
    activate,
    hash: activateHash,
    isPending: activatePending,
    isConfirming: activateConfirming,
    isSuccess: activateSuccess,
    error: activateError,
  } = activateRequest;
  const claimRequest = useClaim();
  const {
    claim,
    hash: claimHash,
    isPending: claimPending,
    isConfirming: claimConfirming,
    isSuccess: claimSuccess,
    error: claimError,
  } = claimRequest;
  const flagRequest = useFlag();
  const {
    flag,
    hash: flagHash,
    isPending: flagPending,
    isConfirming: flagConfirming,
    isSuccess: flagSuccess,
    error: flagError,
  } = flagRequest;
  const recycleRequest = useRecycle();
  const {
    recycle,
    hash: recycleHash,
    isPending: recyclePending,
    isConfirming: recycleConfirming,
    isSuccess: recycleSuccess,
    error: recycleError,
  } = recycleRequest;

  const cardRequests = {
    activate: activateRequest,
    flag: flagRequest,
    recycle: recycleRequest,
  };
  // Which item card was used last, and for what: its ending is shown on that card.
  const [latest, setLatest] = useState<{
    tokenId: bigint;
    action: keyof typeof cardRequests;
  } | null>(null);

  // Pending state for any write
  const anyPending =
    mintPending ||
    mintConfirming ||
    bindPending ||
    bindConfirming ||
    activatePending ||
    activateConfirming ||
    claimPending ||
    claimConfirming ||
    flagPending ||
    flagConfirming ||
    recyclePending ||
    recycleConfirming;

  const addEvent = useCallback(
    (message: string, txHash?: string) => {
      setEvents((prev) => [
        { id: eventId + 1, message, timestamp: new Date().toLocaleTimeString(), txHash },
        ...prev.slice(0, 49),
      ]);
      setEventId((prev) => prev + 1);
    },
    [eventId],
  );

  // Track transaction events
  useEffect(() => {
    if (mintHash) addEvent(`Mint tx sent`, mintHash);
  }, [mintHash]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (mintSuccess) {
      addEvent(`Minted token #${mintedTokenId?.toString() ?? "?"}`, mintHash);
      refetch();
    }
  }, [mintSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (bindHash) addEvent(`Bind tag tx sent`, bindHash);
  }, [bindHash]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (bindSuccess) {
      addEvent(`Tag bound!`, bindHash);
      refetch();
    }
  }, [bindSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activateHash) addEvent(`Activate tx sent`, activateHash);
  }, [activateHash]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activateSuccess) {
      addEvent(`Asset activated!`, activateHash);
      refetch();
    }
  }, [activateSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (claimHash) addEvent(`Claim tx sent`, claimHash);
  }, [claimHash]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (claimSuccess) {
      addEvent(`Asset claimed!`, claimHash);
      refetch();
    }
  }, [claimSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (flagHash) addEvent(`Flag tx sent`, flagHash);
  }, [flagHash]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (flagSuccess) {
      addEvent(`Asset flagged!`, flagHash);
      refetch();
    }
  }, [flagSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (recycleHash) addEvent(`Recycle tx sent`, recycleHash);
  }, [recycleHash]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (recycleSuccess) {
      addEvent(`Asset recycled!`, recycleHash);
      refetch();
    }
  }, [recycleSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  // Log errors
  useEffect(() => {
    if (mintError) addEvent(`Mint: ${explainFailure(mintRequest, ITEM_REQUESTS.mint.why)}`);
  }, [mintError]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (bindError) addEvent(`Bind: ${explainFailure(bindRequest, ITEM_REQUESTS.bind.why)}`);
  }, [bindError]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activateError)
      addEvent(`Activate: ${explainFailure(activateRequest, ITEM_REQUESTS.activate.why)}`);
  }, [activateError]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (claimError) addEvent(`Claim: ${explainFailure(claimRequest, ITEM_REQUESTS.claim.why)}`);
  }, [claimError]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (flagError) addEvent(`Flag: ${explainFailure(flagRequest, ITEM_REQUESTS.flag.why)}`);
  }, [flagError]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (recycleError)
      addEvent(`Recycle: ${explainFailure(recycleRequest, ITEM_REQUESTS.recycle.why)}`);
  }, [recycleError]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleMint() {
    if (!address) return;
    const checksumAddress = getAddress(address);
    const uri =
      mintMetadataURI ||
      `data:application/json;base64,${btoa(JSON.stringify({ name: "Test Asset", description: "Demo" }))}`;
    mint(checksumAddress, uri);
  }

  function handleAction(tokenId: bigint, action: string) {
    switch (action) {
      case "activate":
        setLatest({ tokenId, action });
        activate(tokenId);
        break;
      case "flag":
        setLatest({ tokenId, action });
        flag(tokenId);
        break;
      case "recycle":
        setLatest({ tokenId, action });
        recycle(tokenId);
        break;
      case "bind":
        setBindTokenId(tokenId.toString());
        break;
      case "claim":
        setClaimTokenId(tokenId.toString());
        if (address) setClaimAddress(address);
        break;
    }
  }

  function handleBind() {
    if (!bindTokenId || !bindTagUID) return;
    const tokenId = BigInt(bindTokenId);
    // Convert UID to tag hash via keccak256
    const clean = bindTagUID.replace(/[:\-\s]/g, "").toLowerCase();
    const tagHash = `0x${clean.padEnd(64, "0")}` as `0x${string}`;
    bindTag(tokenId, tagHash);
  }

  function handleClaim() {
    if (!claimTokenId || !claimAddress) return;
    const tokenId = BigInt(claimTokenId);
    const checksumAddr = getAddress(claimAddress) as `0x${string}`;
    claim(tokenId, checksumAddr);
  }

  // State distribution counts
  const stateCounts: Record<string, number> = {};
  for (const a of assets) {
    const label = STATE_LABELS[a.state] ?? "UNKNOWN";
    stateCounts[label] = (stateCounts[label] ?? 0) + 1;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Lifecycle Console</h1>
          <p className="text-sm text-muted-foreground">
            Manage assets on the real TAGITCore contract
          </p>
        </div>
        <ConnectButton />
      </div>

      {/* Testnet Banner */}
      <div className="rounded-lg border border-warning/20 bg-warning/5 px-4 py-2 text-sm text-warning">
        Base Sepolia — TAGITCore: {shortenAddress(contracts.TAGITCore)}
      </div>

      {/* Stats Bar */}
      <div className="flex gap-3 flex-wrap">
        <div className="rounded-lg border border-border bg-muted/60 px-4 py-2">
          <span className="text-muted-foreground text-xs">Total Supply</span>
          <p className="text-lg font-bold text-foreground">{totalSupply}</p>
        </div>
        {Object.entries(stateCounts).map(([label, count]) => (
          <div key={label} className="rounded-lg border border-border bg-muted/60 px-4 py-2">
            <span className="text-muted-foreground text-xs">{label}</span>
            <p className="text-lg font-bold text-foreground">{count}</p>
          </div>
        ))}
      </div>

      {/* Action Forms */}
      {isConnected && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {/* Mint Form */}
          <div className="rounded-xl border border-border bg-muted/60 p-4">
            <h2 className="text-sm font-semibold text-muted-foreground mb-3">Mint New Asset</h2>
            <div className="space-y-2">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  Metadata URI (optional)
                </label>
                <input
                  type="text"
                  value={mintMetadataURI}
                  onChange={(e) => setMintMetadataURI(e.target.value)}
                  placeholder="data:application/json;base64,..."
                  className="w-full px-3 py-2 rounded-lg bg-muted/60 border border-border text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-brand/50"
                />
              </div>
              <button
                onClick={handleMint}
                disabled={mintPending || mintConfirming}
                className="w-full px-4 py-2 rounded-lg bg-brand text-brand-foreground font-semibold text-sm hover:bg-brand/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {mintPending ? "Confirm in wallet..." : mintConfirming ? "Minting..." : "Mint"}
              </button>
              <RequestStatus request={mintRequest} chainId={chainId} {...ITEM_REQUESTS.mint} />
            </div>
          </div>

          {/* Bind Tag Form */}
          <div className="rounded-xl border border-border bg-muted/60 p-4">
            <h2 className="text-sm font-semibold text-muted-foreground mb-3">Bind NFC Tag</h2>
            <div className="space-y-2">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Token ID</label>
                <input
                  type="number"
                  value={bindTokenId}
                  onChange={(e) => setBindTokenId(e.target.value)}
                  placeholder="19"
                  className="w-full px-3 py-2 rounded-lg bg-muted/60 border border-border text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-brand/50"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Tag UID</label>
                <input
                  type="text"
                  value={bindTagUID}
                  onChange={(e) => setBindTagUID(e.target.value)}
                  placeholder="04:A1:B2:C3:D4:E5:F6"
                  className="w-full px-3 py-2 rounded-lg bg-muted/60 border border-border text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-brand/50"
                />
              </div>
              <button
                onClick={handleBind}
                disabled={!bindTokenId || !bindTagUID || bindPending || bindConfirming}
                className="w-full px-4 py-2 rounded-lg bg-highlight text-highlight-foreground font-semibold text-sm hover:bg-highlight/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {bindPending ? "Confirm in wallet..." : bindConfirming ? "Binding..." : "Bind Tag"}
              </button>
              <RequestStatus request={bindRequest} chainId={chainId} {...ITEM_REQUESTS.bind} />
            </div>
          </div>

          {/* Claim Form */}
          <div className="rounded-xl border border-border bg-muted/60 p-4">
            <h2 className="text-sm font-semibold text-muted-foreground mb-3">Claim Asset</h2>
            <div className="space-y-2">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Token ID</label>
                <input
                  type="number"
                  value={claimTokenId}
                  onChange={(e) => setClaimTokenId(e.target.value)}
                  placeholder="19"
                  className="w-full px-3 py-2 rounded-lg bg-muted/60 border border-border text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-brand/50"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1">New Owner</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={claimAddress}
                    onChange={(e) => setClaimAddress(e.target.value)}
                    placeholder="0x..."
                    className="flex-1 px-3 py-2 rounded-lg bg-muted/60 border border-border text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-brand/50"
                  />
                  <button
                    onClick={() => address && setClaimAddress(address)}
                    className="px-2 py-2 rounded-lg border border-border text-muted-foreground text-xs hover:bg-muted/60"
                  >
                    Me
                  </button>
                </div>
              </div>
              <button
                onClick={handleClaim}
                disabled={!claimTokenId || !claimAddress || claimPending || claimConfirming}
                className="w-full px-4 py-2 rounded-lg bg-warning text-warning-foreground font-semibold text-sm hover:bg-warning/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {claimPending ? "Confirm in wallet..." : claimConfirming ? "Claiming..." : "Claim"}
              </button>
              <RequestStatus request={claimRequest} chainId={chainId} {...ITEM_REQUESTS.claim} />
            </div>
          </div>
        </div>
      )}

      {/* Asset Grid */}
      <div>
        <h2 className="text-sm font-semibold text-muted-foreground mb-3">
          Assets {isLoading && <span className="text-muted-foreground">(loading...)</span>}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {assets.map((asset) => {
            const stateColor = STATE_COLORS[asset.state] ?? STATE_COLORS[0];
            const stateLabel = STATE_LABELS[asset.state] ?? "UNKNOWN";
            const next = NEXT_ACTION[asset.state];
            const displayName = `Token #${asset.tokenId.toString()}`;

            return (
              <div
                key={asset.tokenId.toString()}
                className="rounded-xl border border-border bg-muted/60 p-4 space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">#{asset.tokenId.toString()}</p>
                    <p className="text-lg font-semibold text-foreground">{displayName}</p>
                  </div>
                  <span className={`px-3 py-1 rounded-full border text-xs font-bold ${stateColor}`}>
                    {stateLabel}
                  </span>
                </div>

                <div className="space-y-1 text-xs text-muted-foreground">
                  <div className="flex justify-between">
                    <span>Owner</span>
                    <span className="font-mono">{shortenAddress(asset.owner)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Registered</span>
                    <span>{formatTs(asset.timestamp)}</span>
                  </div>
                </div>

                {isConnected && next && (
                  <button
                    onClick={() => handleAction(asset.tokenId, next.action)}
                    disabled={anyPending}
                    className="w-full py-2 rounded-lg border border-border bg-muted/60 text-sm text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                  >
                    {anyPending ? "Pending..." : `${next.label} \u2192`}
                  </button>
                )}

                {latest?.tokenId === asset.tokenId && (
                  <RequestStatus
                    request={cardRequests[latest.action]}
                    chainId={chainId}
                    {...ITEM_REQUESTS[latest.action]}
                  />
                )}
              </div>
            );
          })}

          {assets.length === 0 && !isLoading && (
            <p className="text-muted-foreground text-sm col-span-3 text-center py-8">
              No assets found. Connect wallet and mint one above.
            </p>
          )}
        </div>
      </div>

      {/* Event Log */}
      <div className="rounded-xl border border-border bg-muted/60 p-4">
        <h2 className="text-sm font-semibold text-muted-foreground mb-3">
          Recent Events ({events.length})
        </h2>
        <div className="space-y-1 max-h-48 overflow-y-auto font-mono text-xs">
          {events.length === 0 ? (
            <p className="text-muted-foreground text-center py-4">
              Transactions will appear here...
            </p>
          ) : (
            events.map((ev) => (
              <div key={ev.id} className="flex items-center gap-2 text-muted-foreground">
                <span className="text-muted-foreground w-16 flex-shrink-0">{ev.timestamp}</span>
                <span className="flex-1">{ev.message}</span>
                {ev.txHash && (
                  <a
                    href={getExplorerTxUrl(chainId, ev.txHash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-brand hover:underline flex-shrink-0"
                  >
                    View
                  </a>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Contract Info */}
      <div className="text-center text-xs text-muted-foreground space-y-1">
        <p>
          Contract:{" "}
          <a
            href={`https://sepolia.basescan.org/address/${contracts.TAGITCore}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand hover:underline"
          >
            {shortenAddress(contracts.TAGITCore)}
          </a>
        </p>
        <p>Powered by TAG IT Network on Base Sepolia</p>
      </div>
    </div>
  );
}
