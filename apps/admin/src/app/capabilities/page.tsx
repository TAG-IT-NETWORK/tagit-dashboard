"use client";

export const dynamic = "force-dynamic";

import { useCallback, useEffect, useState } from "react";
import { useChainId } from "wagmi";
import {
  CapabilityIds,
  CapabilityIdNames,
  CapabilityHashes,
  useGrantCapability,
  useRevokeCapability,
  type CapabilityId,
} from "@tagit/contracts";
import { ChangeStatus } from "@/components/change-status";
import { WagmiGuard } from "@/components/wagmi-guard";
import { getAddress } from "viem";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  Button,
  Badge,
  Input,
} from "@tagit/ui";
import { Shield, Key, Users, Plus, Minus, X, Search, Check, AlertCircle, Copy } from "lucide-react";
import {
  COUNTED_WALLETS,
  sumHolderCounts,
  useCapabilityHolderCounts,
} from "@/lib/hooks/use-badge-holder-counts";

type CapabilityKey = keyof typeof CapabilityIds;

// Capability static info — holders are resolved from on-chain data
interface CapabilityInfo {
  key: CapabilityKey;
  name: string;
  id: CapabilityId;
  hash: string; // For display only
  description: string;
  riskLevel: "low" | "medium" | "high";
}

const capabilityInfoList: CapabilityInfo[] = [
  {
    key: "MINTER",
    name: CapabilityIdNames.MINTER,
    id: CapabilityIds.MINTER,
    hash: CapabilityHashes.MINTER,
    description: "Can mint new asset tokens",
    riskLevel: "medium",
  },
  {
    key: "BINDER",
    name: CapabilityIdNames.BINDER,
    id: CapabilityIds.BINDER,
    hash: CapabilityHashes.BINDER,
    description: "Can bind assets to physical tags",
    riskLevel: "medium",
  },
  {
    key: "ACTIVATOR",
    name: CapabilityIdNames.ACTIVATOR,
    id: CapabilityIds.ACTIVATOR,
    hash: CapabilityHashes.ACTIVATOR,
    description: "Can activate bound assets",
    riskLevel: "low",
  },
  {
    key: "CLAIMER",
    name: CapabilityIdNames.CLAIMER,
    id: CapabilityIds.CLAIMER,
    hash: CapabilityHashes.CLAIMER,
    description: "Can claim assets on behalf of users",
    riskLevel: "low",
  },
  {
    key: "FLAGGER",
    name: CapabilityIdNames.FLAGGER,
    id: CapabilityIds.FLAGGER,
    hash: CapabilityHashes.FLAGGER,
    description: "Can flag assets for review",
    riskLevel: "medium",
  },
  {
    key: "RESOLVER",
    name: CapabilityIdNames.RESOLVER,
    id: CapabilityIds.RESOLVER,
    hash: CapabilityHashes.RESOLVER,
    description: "Can resolve flagged assets",
    riskLevel: "high",
  },
  {
    key: "RECYCLER",
    name: CapabilityIdNames.RECYCLER,
    id: CapabilityIds.RECYCLER,
    hash: CapabilityHashes.RECYCLER,
    description: "Can recycle decommissioned assets",
    riskLevel: "medium",
  },
];

function getRiskColor(level: string): string {
  switch (level) {
    case "low":
      return "bg-success/10 text-success border-success/20";
    case "medium":
      return "bg-warning/10 text-warning border-warning/20";
    case "high":
      return "bg-destructive/10 text-destructive border-destructive/20";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

function getRiskBadgeVariant(level: string): "default" | "secondary" | "outline" | "destructive" {
  switch (level) {
    case "high":
      return "destructive";
    case "medium":
      return "default";
    default:
      return "secondary";
  }
}

function truncateHash(hash: string, chars = 8): string {
  return `${hash.slice(0, chars + 2)}...${hash.slice(-chars)}`;
}

interface GrantRevokeModalProps {
  capability: CapabilityInfo;
  mode: "grant" | "revoke";
  onClose: () => void;
  /** The chain confirmed the change. */
  onChanged: () => void;
}

function GrantRevokeModal({ capability, mode, onClose, onChanged }: GrantRevokeModalProps) {
  const chainId = useChainId();
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { grantCapability, ...granting } = useGrantCapability();
  const { revokeCapability, ...revoking } = useRevokeCapability();
  const change = mode === "grant" ? granting : revoking;
  const busy = change.isPending || change.isConfirming;
  const success = change.isSuccess;

  useEffect(() => {
    if (!success) return;
    onChanged();
    const timer = setTimeout(onClose, 1500);
    return () => clearTimeout(timer);
  }, [success, onChanged, onClose]);

  const isValidAddress = /^0x[a-fA-F0-9]{40}$/.test(address);

  const handleSubmit = () => {
    if (!isValidAddress) {
      setError("Please enter a valid Ethereum address");
      return;
    }

    setError(null);

    try {
      const normalizedAddress = getAddress(address);
      if (mode === "grant") {
        grantCapability(normalizedAddress, capability.id);
      } else {
        revokeCapability(normalizedAddress, capability.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transaction failed");
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <Card className="w-full max-w-md mx-4">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              {mode === "grant" ? (
                <Plus className="h-5 w-5 text-success" />
              ) : (
                <Minus className="h-5 w-5 text-destructive" />
              )}
              {mode === "grant" ? "Grant" : "Revoke"} Capability
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={onClose}>
              <X className="h-4 w-4" />
            </Button>
          </div>
          <CardDescription>
            {mode === "grant"
              ? `Grant the ${capability.name} capability to a user`
              : `Revoke the ${capability.name} capability from a user`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="p-3 rounded-lg border bg-muted/50">
            <div className="flex items-center justify-between mb-2">
              <Badge variant={getRiskBadgeVariant(capability.riskLevel)}>{capability.name}</Badge>
              <Badge variant="outline" className="text-xs">
                {capability.riskLevel.toUpperCase()} RISK
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">{capability.description}</p>
          </div>

          {capability.riskLevel === "high" && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 text-destructive">
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              <span className="text-sm">
                This is a high-risk capability. Ensure the recipient is authorized.
              </span>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-sm font-medium">User Address</label>
            <Input
              placeholder="0x..."
              value={address}
              disabled={busy || success}
              onChange={(e) => {
                setAddress(e.target.value);
                setError(null);
              }}
              className={error ? "border-destructive" : ""}
            />
            {address && !isValidAddress && (
              <p className="text-sm text-destructive">Invalid address format</p>
            )}
          </div>

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 text-destructive">
              <AlertCircle className="h-4 w-4" />
              <span className="text-sm">{error}</span>
            </div>
          )}

          <ChangeStatus action={mode} what="capability" change={change} chainId={chainId} />
          {busy && (
            <p className="text-xs text-muted-foreground">
              Closing this window does not cancel the request.
            </p>
          )}

          <div className="flex gap-2 pt-2">
            <Button variant="outline" onClick={onClose} disabled={busy} className="flex-1">
              {success ? "Close" : "Cancel"}
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={!isValidAddress || busy || success}
              className="flex-1"
              variant={mode === "grant" ? "default" : "destructive"}
            >
              {busy ? (
                "Processing..."
              ) : success ? (
                <>
                  <Check className="h-4 w-4 mr-1" />
                  Done
                </>
              ) : mode === "grant" ? (
                <>
                  <Plus className="h-4 w-4 mr-1" />
                  Grant Capability
                </>
              ) : (
                <>
                  <Minus className="h-4 w-4 mr-1" />
                  Revoke Capability
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function CapabilitiesPage() {
  return (
    <WagmiGuard>
      <CapabilitiesContent />
    </WagmiGuard>
  );
}

function CapabilitiesContent() {
  const [searchQuery, setSearchQuery] = useState("");
  const [riskFilter, setRiskFilter] = useState<string | null>(null);
  const [modalState, setModalState] = useState<{
    capability: CapabilityInfo;
    mode: "grant" | "revoke";
  } | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  // Live on-chain holder counts among the known wallets; null = could not be read
  const {
    counts: holderCounts,
    isLoading: countsLoading,
    refetch: recount,
  } = useCapabilityHolderCounts();
  const closeModal = useCallback(() => setModalState(null), []);

  const handleCopyHash = async (hash: string) => {
    await navigator.clipboard.writeText(hash);
    setCopiedHash(hash);
    setTimeout(() => setCopiedHash(null), 2000);
  };

  const filteredCapabilities = capabilityInfoList.filter((cap) => {
    const matchesSearch =
      cap.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cap.description.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesRisk = !riskFilter || cap.riskLevel === riskFilter;
    return matchesSearch && matchesRisk;
  });

  const riskLevels = [
    {
      value: "low",
      label: "Low",
      count: capabilityInfoList.filter((c) => c.riskLevel === "low").length,
    },
    {
      value: "medium",
      label: "Medium",
      count: capabilityInfoList.filter((c) => c.riskLevel === "medium").length,
    },
    {
      value: "high",
      label: "High",
      count: capabilityInfoList.filter((c) => c.riskLevel === "high").length,
    },
  ];

  const totalHolders = sumHolderCounts(capabilityInfoList.map((c) => holderCounts[c.key]));

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Capability Management</h1>
          <p className="text-muted-foreground">Manage operational capabilities and permissions</p>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-primary/10">
                <Key className="h-5 w-5 text-primary" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Total Capabilities</p>
                <p className="text-2xl font-bold">{capabilityInfoList.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-info/10">
                <Users className="h-5 w-5 text-info" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Total Grants</p>
                <p className="text-2xl font-bold">
                  {countsLoading ? (
                    <span className="animate-pulse text-muted-foreground">—</span>
                  ) : (
                    (totalHolders ?? "Unknown")
                  )}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-warning/10">
                <Shield className="h-5 w-5 text-warning" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Medium Risk</p>
                <p className="text-2xl font-bold">
                  {capabilityInfoList.filter((c) => c.riskLevel === "medium").length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-destructive/10">
                <Shield className="h-5 w-5 text-destructive" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">High Risk</p>
                <p className="text-2xl font-bold">
                  {capabilityInfoList.filter((c) => c.riskLevel === "high").length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <p className="text-sm text-muted-foreground">
        The counts cover the {COUNTED_WALLETS} wallets on the Users list. A change to any other
        wallet does not show in them.
      </p>

      {/* Filters */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col md:flex-row gap-4">
            {/* Search */}
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search capabilities..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>

            {/* Risk Level Filters */}
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Risk:</span>
              <Badge
                variant={riskFilter === null ? "default" : "outline"}
                className="cursor-pointer"
                onClick={() => setRiskFilter(null)}
              >
                All
              </Badge>
              {riskLevels.map((level) => (
                <Badge
                  key={level.value}
                  variant={riskFilter === level.value ? "default" : "outline"}
                  className="cursor-pointer"
                  onClick={() => setRiskFilter(level.value)}
                >
                  {level.label} ({level.count})
                </Badge>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Capabilities Table */}
      <Card>
        <CardContent className="pt-6">
          <div className="rounded-md border">
            <table className="w-full">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                    Capability
                  </th>
                  <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                    Hash
                  </th>
                  <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                    Risk Level
                  </th>
                  <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                    Holders
                  </th>
                  <th className="px-4 py-3 text-right text-sm font-medium text-muted-foreground">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredCapabilities.map((cap) => (
                  <tr
                    key={cap.key}
                    className="border-b last:border-0 hover:bg-muted/50 transition-colors"
                  >
                    <td className="px-4 py-4">
                      <div>
                        <div className="font-medium">{cap.name}</div>
                        <div className="text-sm text-muted-foreground">{cap.description}</div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2">
                        <code className="text-sm text-muted-foreground">
                          {truncateHash(cap.hash)}
                        </code>
                        <button
                          onClick={() => handleCopyHash(cap.hash)}
                          className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                          title="Copy full hash"
                        >
                          {copiedHash === cap.hash ? (
                            <Check className="h-3.5 w-3.5 text-success" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <Badge variant={getRiskBadgeVariant(cap.riskLevel)}>
                        {cap.riskLevel.toUpperCase()}
                      </Badge>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-muted-foreground" />
                        {countsLoading ? (
                          <span className="animate-pulse text-muted-foreground font-medium">—</span>
                        ) : (
                          <span className="font-medium">{holderCounts[cap.key] ?? "Unknown"}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setModalState({ capability: cap, mode: "grant" })}
                        >
                          <Plus className="h-4 w-4 mr-1" />
                          Grant
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setModalState({ capability: cap, mode: "revoke" })}
                        >
                          <Minus className="h-4 w-4 mr-1" />
                          Revoke
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {filteredCapabilities.length === 0 && (
            <div className="py-12 text-center">
              <p className="text-muted-foreground">No capabilities found matching your criteria.</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Grant/Revoke Modal */}
      {modalState && (
        <GrantRevokeModal
          capability={modalState.capability}
          mode={modalState.mode}
          onClose={closeModal}
          onChanged={recount}
        />
      )}
    </div>
  );
}
