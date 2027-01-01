"use client";

export const dynamic = "force-dynamic";

import { useState, useEffect, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AssetState,
  AssetStateNames,
  useAsset,
  useApproveResolve,
  useResolve,
  useResolveApprovalStatus,
  useTagByToken,
  getExplorerTxUrl,
} from "@tagit/contracts";
import { useChainId, useAccount } from "wagmi";
import { ClearRequestPanel } from "@/components/clear-requests/clear-request-panel";
import { WagmiGuard } from "@/components/wagmi-guard";
import { RequireCapability, Capabilities } from "@/components/require-capability";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  Button,
  Badge,
  Input,
  StateBadge,
  AddressBadge,
  PriorityBadge,
  calculatePriority,
  formatTimeOpen,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@tagit/ui";
import { ArrowLeft, Flag, Shield, ExternalLink, Clock, Package, CheckCircle } from "lucide-react";

interface ResolveDetailPageProps {
  params: Promise<{ id: string }>;
}

// tagit-services base URL (Recovery Resolver Agent). Public read endpoints.
const SERVICES_URL = process.env.NEXT_PUBLIC_SERVICES_URL ?? "http://localhost:3100";

interface AgentDecision {
  ts: number;
  tokenId: string;
  rightfulOwner: string;
  riskScore: number | null;
  action: "approved" | "abstained" | "skipped";
  reason: string;
  txHash?: string;
  explorerUrl?: string;
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface ResolutionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (newOwner: string, notes: string) => void;
  tokenId: string;
}

function ResolutionModal({ isOpen, onClose, onConfirm, tokenId }: ResolutionModalProps) {
  const [newOwner, setNewOwner] = useState("");
  const [notes, setNotes] = useState("");

  const isValidAddress = /^0x[0-9a-fA-F]{40}$/.test(newOwner);
  const canSubmit = isValidAddress && notes.length >= 10;

  const handleSubmit = () => {
    if (!canSubmit) return;
    onConfirm(newOwner, notes);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle className="h-5 w-5 text-success" />
            Start Resolution
          </DialogTitle>
          <DialogDescription>
            Resolving requires a 2-of-3 resolver quorum: two different RESOLVER wallets approve,
            then the transfer executes. Enter the rightful owner to begin.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="p-3 rounded-lg bg-muted/50 border">
            <div className="text-sm text-muted-foreground">Asset</div>
            <div className="font-mono font-medium">#{tokenId}</div>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">New Owner Address</label>
            <Input
              value={newOwner}
              onChange={(e) => setNewOwner(e.target.value)}
              placeholder="0x..."
              className="font-mono"
            />
            {newOwner && !isValidAddress && (
              <p className="text-xs text-destructive">Invalid Ethereum address</p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">
              Notes <span className="text-muted-foreground">(min 10 characters)</span>
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Resolution notes..."
              className="w-full min-h-[80px] p-3 rounded-md border bg-background resize-none"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="bg-success hover:bg-success/90 text-success-foreground"
          >
            Begin Approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AccessDenied() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
      <div className="p-4 rounded-full bg-destructive/10">
        <Shield className="h-12 w-12 text-destructive" />
      </div>
      <h1 className="text-2xl font-bold">Access Denied</h1>
      <p className="text-muted-foreground text-center max-w-md">
        You need the RESOLVER capability to access the resolution flow.
      </p>
      <Link href="/dashboard">
        <Button variant="outline">Return to Dashboard</Button>
      </Link>
    </div>
  );
}

function ResolveDetailContent({ tokenId }: { tokenId: string }) {
  const chainId = useChainId();
  const router = useRouter();
  const [showResolveModal, setShowResolveModal] = useState(false);
  const [txSuccess, setTxSuccess] = useState(false);
  // The rightful owner the operator wants to transfer to. Set when the modal is
  // confirmed; presence of this value reveals the multi-signer approval workflow.
  const [proposedOwner, setProposedOwner] = useState<`0x${string}` | null>(null);

  const { address: connectedAddress } = useAccount();

  // Fetch live asset data
  const {
    asset: contractAsset,
    isLoading: assetLoading,
    error: assetError,
    refetch: refetchAsset,
  } = useAsset(BigInt(tokenId));

  // Approval step (quorum) — must reach RESOLVE_QUORUM before resolve() can execute
  const {
    approveResolve,
    hash: approveHash,
    isPending: approvePending,
    isConfirming: approveConfirming,
    isSuccess: approveSuccess,
    error: approveError,
  } = useApproveResolve();

  // Execution step
  const {
    resolve,
    hash: txHash,
    isPending,
    isConfirming,
    isSuccess,
    error: resolveError,
  } = useResolve();

  // Live quorum status (how many approvals collected, locked-in recipient)
  const {
    approvalCount,
    recipient: onchainRecipient,
    quorumReached,
    refetch: refetchStatus,
  } = useResolveApprovalStatus(BigInt(tokenId));

  // Recovery Resolver Agent decision for this token (if the agent auto-approved)
  const [agentDecision, setAgentDecision] = useState<AgentDecision | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`${SERVICES_URL}/api/v1/recovery/decisions`, {
      headers: { "ngrok-skip-browser-warning": "true" },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { decisions?: AgentDecision[] } | null) => {
        if (cancelled || !d?.decisions) return;
        const hit = d.decisions.find((x) => x.tokenId === tokenId && x.action === "approved");
        setAgentDecision(hit ?? null);
      })
      .catch(() => {
        /* services offline — badge simply won't show */
      });
    return () => {
      cancelled = true;
    };
  }, [tokenId, txSuccess]);

  // Once the first approver locks a recipient on-chain, that address is binding.
  // Subsequent approvals and the final resolve MUST use it, or the contract reverts
  // with RecipientMismatch.
  const ZERO = "0x0000000000000000000000000000000000000000";
  const lockedRecipient = onchainRecipient && onchainRecipient !== ZERO ? onchainRecipient : null;
  const effectiveOwner = lockedRecipient ?? proposedOwner;
  const recipientConflict =
    !!lockedRecipient &&
    !!proposedOwner &&
    lockedRecipient.toLowerCase() !== proposedOwner.toLowerCase();
  const approvals = approvalCount !== undefined ? Number(approvalCount) : 0;
  const anyTxBusy = approvePending || approveConfirming || isPending || isConfirming;

  // Tag hash for display
  const { data: tagHash } = useTagByToken(BigInt(tokenId));

  // Calculate priority from timestamp (when it was flagged)
  const flaggedAt = contractAsset ? Number(contractAsset.timestamp) * 1000 : Date.now();
  const priority = calculatePriority(flaggedAt);

  // Check if asset is actually flagged
  const isFlagged = contractAsset?.state === AssetState.FLAGGED;

  // Handle successful resolution
  useEffect(() => {
    if (isSuccess && !txSuccess) {
      setTxSuccess(true);
      // Refetch asset data after resolution
      setTimeout(() => {
        refetchAsset();
      }, 2000);
    }
  }, [isSuccess, txSuccess, refetchAsset]);

  // After an approval confirms, re-read the on-chain quorum status so the UI
  // reflects the new approval count and locked recipient. Delayed slightly so the
  // read lands on a block that includes the approval tx.
  useEffect(() => {
    if (approveSuccess) {
      const t = setTimeout(() => refetchStatus(), 2000);
      return () => clearTimeout(t);
    }
  }, [approveSuccess, approveHash, refetchStatus]);

  // Modal confirm: capture the rightful owner and reveal the approval workflow.
  const handleStartResolution = (newOwner: string, _notes: string) => {
    setProposedOwner(newOwner as `0x${string}`);
  };

  // Step 1/2: current connected wallet approves the resolution.
  const handleApprove = () => {
    if (!effectiveOwner) return;
    approveResolve(BigInt(tokenId), effectiveOwner as `0x${string}`);
  };

  // Step 3: execute once quorum is reached.
  const handleExecuteResolve = () => {
    if (!effectiveOwner || !quorumReached) return;
    resolve(BigInt(tokenId), effectiveOwner as `0x${string}`);
  };

  // Loading state
  if (assetLoading) {
    return (
      <div className="space-y-6">
        <Button variant="ghost" asChild>
          <Link href="/resolve">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Queue
          </Link>
        </Button>
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-muted-foreground">Loading asset data...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Error state
  if (assetError) {
    return (
      <div className="space-y-6">
        <Button variant="ghost" asChild>
          <Link href="/resolve">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Queue
          </Link>
        </Button>
        <Card className="border-destructive">
          <CardContent className="py-12 text-center">
            <p className="text-destructive">Error loading asset: {assetError.message}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Asset not found or not flagged
  if (!contractAsset || contractAsset.owner === "0x0000000000000000000000000000000000000000") {
    return (
      <div className="space-y-6">
        <Button variant="ghost" asChild>
          <Link href="/resolve">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Queue
          </Link>
        </Button>
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-muted-foreground">Asset #{tokenId} not found.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Asset not flagged anymore (already resolved)
  if (!isFlagged && txSuccess) {
    return (
      <div className="space-y-6">
        <Button variant="ghost" asChild>
          <Link href="/resolve">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Queue
          </Link>
        </Button>
        <Card className="border-success">
          <CardContent className="py-12 text-center space-y-4">
            <CheckCircle className="h-12 w-12 text-success mx-auto" />
            <h2 className="text-lg font-semibold text-success">Resolution Successful!</h2>
            <p className="text-muted-foreground">
              Asset #{tokenId} has been resolved. Current state:{" "}
              {AssetStateNames[contractAsset.state as keyof typeof AssetStateNames]}
            </p>
            {txHash && (
              <a
                href={getExplorerTxUrl(chainId, txHash)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline inline-flex items-center gap-1"
              >
                View transaction <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <div className="pt-4">
              <Button asChild>
                <Link href="/resolve">Return to Queue</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Only what the chain says. Nothing here may be filled in with a guess: staff
  // decide on this page who gets the item back.
  const asset = {
    tokenId,
    owner: contractAsset.owner,
    tagId:
      tagHash && tagHash !== "0x0000000000000000000000000000000000000000000000000000000000000000"
        ? (tagHash as string)
        : null,
    flaggedAt,
  };

  return (
    <div className="space-y-6">
      {/* Back Button */}
      <Button variant="ghost" asChild>
        <Link href="/resolve">
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Queue
        </Link>
      </Button>

      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold font-mono">#{tokenId}</h1>
            <StateBadge state={contractAsset.state} />
            {isFlagged && <PriorityBadge priority={priority} />}
          </div>
          {isFlagged && (
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <Clock className="h-4 w-4" />
              <span>Flagged {formatTimeOpen(asset.flaggedAt)} ago</span>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* The owner's request to clear the report, and the brand's answer */}
          <ClearRequestPanel
            tokenId={tokenId}
            reported={isFlagged}
            approvals={approvals}
            onChanged={() => {
              refetchAsset();
              refetchStatus();
            }}
          />

          {/* Flag Details Card */}
          {isFlagged && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Flag className="h-5 w-5 text-destructive" />
                  Flag Details
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <div className="text-sm text-muted-foreground mb-1">Flagged At</div>
                    <div className="text-sm">{formatDate(asset.flaggedAt)}</div>
                  </div>
                  <div>
                    <div className="text-sm text-muted-foreground mb-1">Time Open</div>
                    <div className="text-sm font-mono">{formatTimeOpen(asset.flaggedAt)}</div>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">
                  Who flagged this item, its past owners and its tag checks are not available here
                  yet. If the owner reported it, their reason is under Owner actions on the{" "}
                  <Link href={`/assets/${tokenId}`} className="text-primary hover:underline">
                    asset page
                  </Link>
                  .
                </p>
              </CardContent>
            </Card>
          )}

          {/* Asset Summary Card */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Package className="h-5 w-5" />
                Asset Summary
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="text-sm text-muted-foreground mb-1">Owner</div>
                  <AddressBadge address={asset.owner} chainId={chainId} />
                </div>
                <div>
                  <div className="text-sm text-muted-foreground mb-1">Tag ID</div>
                  {asset.tagId ? (
                    <code className="text-xs break-all">{asset.tagId}</code>
                  ) : (
                    <span className="text-muted-foreground">Not bound</span>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <div className="text-sm text-muted-foreground mb-1">Metadata</div>
                  <span className="text-sm text-muted-foreground">Requires indexer</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar - Resolution Actions */}
        <div className="space-y-6">
          {/* Transaction Status */}
          {(anyTxBusy || approveError || resolveError) && (
            <Card className={approveError || resolveError ? "border-destructive" : "border-info"}>
              <CardContent className="pt-6">
                {(approvePending || isPending) && (
                  <div className="flex items-center gap-2 text-info">
                    <Clock className="h-4 w-4 animate-pulse" />
                    <span className="text-sm">
                      {approvePending
                        ? "Confirm approval in wallet..."
                        : "Confirm resolve in wallet..."}
                    </span>
                  </div>
                )}
                {(approveConfirming || isConfirming) && (
                  <div className="flex items-center gap-2 text-info">
                    <Clock className="h-4 w-4 animate-spin" />
                    <span className="text-sm">
                      {approveConfirming ? "Approval confirming..." : "Resolve confirming..."}
                    </span>
                  </div>
                )}
                {(approveError || resolveError) && (
                  <div className="text-sm text-destructive">
                    Error: {(approveError ?? resolveError)?.message?.slice(0, 140)}
                  </div>
                )}
                {(approveHash || txHash) && !isSuccess && (
                  <a
                    href={getExplorerTxUrl(chainId, (txHash ?? approveHash) as `0x${string}`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary hover:underline mt-2 inline-flex items-center gap-1"
                  >
                    View on Basescan <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </CardContent>
            </Card>
          )}

          <Card className="border-2 border-dashed">
            <CardHeader>
              <CardTitle>Resolution Actions</CardTitle>
              <CardDescription>
                {isFlagged
                  ? "2-of-3 resolver quorum — two different wallets approve, then resolve"
                  : "Asset is not currently flagged"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!isFlagged && (
                <div className="p-3 rounded-lg bg-warning/10 border border-warning/20 mb-4">
                  <p className="text-sm text-warning">
                    This asset is in state "
                    {AssetStateNames[contractAsset.state as keyof typeof AssetStateNames]}" and
                    cannot be resolved.
                  </p>
                </div>
              )}

              {/* Phase A: no proposed owner yet → open the modal */}
              {isFlagged && !proposedOwner && approvals === 0 && (
                <>
                  <Button
                    onClick={() => setShowResolveModal(true)}
                    className="w-full bg-success hover:bg-success/90 text-success-foreground"
                    disabled={anyTxBusy}
                  >
                    <CheckCircle className="h-4 w-4 mr-2" />
                    Start Resolution
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Begins a 2-of-3 approval. You&apos;ll approve with one resolver wallet, switch
                    accounts, approve with a second, then execute.
                  </p>
                </>
              )}

              {/* Phase B: approval workflow */}
              {isFlagged && (proposedOwner || approvals > 0) && (
                <div className="space-y-4">
                  {/* Quorum progress */}
                  <div className="p-3 rounded-lg bg-muted/50 border space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground">Approvals</span>
                      <span className="font-mono font-medium">
                        {approvals} / 2 {quorumReached && <span className="text-success">✓</span>}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground">Recipient</span>
                      <AddressBadge
                        address={effectiveOwner ?? ZERO}
                        chainId={chainId}
                        showEtherscan={false}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground">Your wallet</span>
                      {connectedAddress ? (
                        <AddressBadge
                          address={connectedAddress}
                          showCopy={false}
                          showEtherscan={false}
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground">not connected</span>
                      )}
                    </div>

                    {/* Autonomous agent attribution — shown when the Recovery
                        Resolver Agent (ERC-8004) cast approval #1 for this token */}
                    {agentDecision && (
                      <div className="pt-2 border-t space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-muted-foreground">Approval 1</span>
                          <Badge className="bg-highlight/15 text-highlight border-highlight/30 gap-1">
                            <Shield className="h-3 w-3" />
                            Recovery Agent (auto)
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          ERC-8004 agent auto-approved
                          {agentDecision.riskScore !== null
                            ? ` (fraud risk ${agentDecision.riskScore}/100)`
                            : ""}
                          {agentDecision.explorerUrl && (
                            <>
                              {" — "}
                              <a
                                href={agentDecision.explorerUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline"
                              >
                                tx
                              </a>
                            </>
                          )}
                          . You provide approval&nbsp;2 + execute.
                        </p>
                      </div>
                    )}
                  </div>

                  {recipientConflict && (
                    <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20">
                      <p className="text-xs text-destructive">
                        The first approver locked recipient {lockedRecipient?.slice(0, 10)}…, which
                        differs from the address you entered. Approvals must agree — the locked
                        recipient will be used.
                      </p>
                    </div>
                  )}

                  {/* Step 1/2: approve */}
                  {!quorumReached && (
                    <>
                      <Button
                        onClick={handleApprove}
                        className="w-full"
                        disabled={anyTxBusy || !effectiveOwner}
                      >
                        <Shield className="h-4 w-4 mr-2" />
                        Approve with this wallet ({approvals === 0 ? "1st" : "2nd"} of 2)
                      </Button>
                      {approvals > 0 && (
                        <p className="text-xs text-warning">
                          ⚠️ Now switch to your <strong>second</strong> RESOLVER account in your
                          wallet extension (MetaMask → switch account), then click Approve again.
                          The same address cannot approve twice.
                        </p>
                      )}
                    </>
                  )}

                  {/* Step 3: execute */}
                  {quorumReached && (
                    <Button
                      onClick={handleExecuteResolve}
                      className="w-full bg-success hover:bg-success/90 text-success-foreground"
                      disabled={anyTxBusy}
                    >
                      <CheckCircle className="h-4 w-4 mr-2" />
                      Execute Resolve &amp; Transfer
                    </Button>
                  )}

                  <button
                    onClick={() => setProposedOwner(null)}
                    className="text-xs text-muted-foreground hover:underline"
                    disabled={anyTxBusy || approvals > 0}
                  >
                    Cancel / change recipient
                  </button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Quick Stats */}
          {isFlagged && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Asset Stats</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Time Open</span>
                  <span className="font-mono text-sm">{formatTimeOpen(asset.flaggedAt)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Priority</span>
                  <PriorityBadge priority={priority} showIcon={false} />
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Resolution Modal */}
      <ResolutionModal
        isOpen={showResolveModal}
        onClose={() => setShowResolveModal(false)}
        onConfirm={handleStartResolution}
        tokenId={tokenId}
      />
    </div>
  );
}

export default function ResolveDetailPage(props: ResolveDetailPageProps) {
  const params = use(props.params);
  return (
    <WagmiGuard>
      <RequireCapability capability={Capabilities.RESOLVER}>
        <ResolveDetailContent tokenId={params.id} />
      </RequireCapability>
    </WagmiGuard>
  );
}
