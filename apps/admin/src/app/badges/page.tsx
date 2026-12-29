"use client";

export const dynamic = "force-dynamic";

import { useCallback, useEffect, useState } from "react";
import { useChainId } from "wagmi";
import { BadgeIds, BadgeIdNames, useGrantBadge, useRevokeBadge } from "@tagit/contracts";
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
import { Shield, Award, Users, Plus, Minus, X, Search, Check, AlertCircle } from "lucide-react";
import {
  COUNTED_WALLETS,
  sumHolderCounts,
  useBadgeHolderCounts,
} from "@/lib/hooks/use-badge-holder-counts";

// Badge static info — holders are resolved from on-chain data
interface BadgeInfo {
  id: number;
  name: string;
  category: "kyc" | "role" | "authority";
  description: string;
}

const badgeInfoList: BadgeInfo[] = [
  {
    id: BadgeIds.KYC_L1,
    name: BadgeIdNames[BadgeIds.KYC_L1],
    category: "kyc",
    description: "Basic identity verification",
  },
  {
    id: BadgeIds.KYC_L2,
    name: BadgeIdNames[BadgeIds.KYC_L2],
    category: "kyc",
    description: "Enhanced identity verification with document check",
  },
  {
    id: BadgeIds.KYC_L3,
    name: BadgeIdNames[BadgeIds.KYC_L3],
    category: "kyc",
    description: "Full identity verification with in-person validation",
  },
  {
    id: BadgeIds.MANUFACTURER,
    name: BadgeIdNames[BadgeIds.MANUFACTURER],
    category: "role",
    description: "Authorized product manufacturer",
  },
  {
    id: BadgeIds.RETAILER,
    name: BadgeIdNames[BadgeIds.RETAILER],
    category: "role",
    description: "Authorized retail distributor",
  },
  {
    id: BadgeIds.GOV_MIL,
    name: BadgeIdNames[BadgeIds.GOV_MIL],
    category: "authority",
    description: "Government or military authority",
  },
  {
    id: BadgeIds.LAW_ENFORCEMENT,
    name: BadgeIdNames[BadgeIds.LAW_ENFORCEMENT],
    category: "authority",
    description: "Law enforcement authority",
  },
];

function getCategoryIcon(category: string) {
  switch (category) {
    case "kyc":
      return Shield;
    case "role":
      return Award;
    case "authority":
      return Shield;
    default:
      return Shield;
  }
}

function getCategoryColor(category: string): string {
  switch (category) {
    case "kyc":
      return "bg-info/10 text-info border-info/20";
    case "role":
      return "bg-success/10 text-success border-success/20";
    case "authority":
      return "bg-destructive/10 text-destructive border-destructive/20";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

interface GrantRevokeModalProps {
  badge: BadgeInfo;
  mode: "grant" | "revoke";
  onClose: () => void;
  /** The chain confirmed the change. */
  onChanged: () => void;
}

function GrantRevokeModal({ badge, mode, onClose, onChanged }: GrantRevokeModalProps) {
  const chainId = useChainId();
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { grantBadge, ...granting } = useGrantBadge();
  const { revokeBadge, ...revoking } = useRevokeBadge();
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
        grantBadge(normalizedAddress, badge.id);
      } else {
        revokeBadge(normalizedAddress, badge.id);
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
              {mode === "grant" ? "Grant" : "Revoke"} Badge
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={onClose}>
              <X className="h-4 w-4" />
            </Button>
          </div>
          <CardDescription>
            {mode === "grant"
              ? `Grant the ${badge.name} badge to a user`
              : `Revoke the ${badge.name} badge from a user`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="p-3 rounded-lg border bg-muted/50">
            <div className="flex items-center gap-2">
              <Badge variant={badge.category === "authority" ? "destructive" : "default"}>
                {badge.name}
              </Badge>
              <span className="text-sm text-muted-foreground">{badge.description}</span>
            </div>
          </div>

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

          <ChangeStatus action={mode} what="badge" change={change} chainId={chainId} />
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
                  Grant Badge
                </>
              ) : (
                <>
                  <Minus className="h-4 w-4 mr-1" />
                  Revoke Badge
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function BadgesPage() {
  return (
    <WagmiGuard>
      <BadgesContent />
    </WagmiGuard>
  );
}

function BadgesContent() {
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [modalState, setModalState] = useState<{
    badge: BadgeInfo;
    mode: "grant" | "revoke";
  } | null>(null);

  // Live on-chain holder counts among the known wallets; null = could not be read
  const {
    counts: holderCounts,
    isLoading: countsLoading,
    refetch: recount,
  } = useBadgeHolderCounts();
  const closeModal = useCallback(() => setModalState(null), []);

  const filteredBadges = badgeInfoList.filter((badge) => {
    const matchesSearch =
      badge.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      badge.description.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = !categoryFilter || badge.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  const categories = [
    { value: "kyc", label: "KYC", count: badgeInfoList.filter((b) => b.category === "kyc").length },
    {
      value: "role",
      label: "Role",
      count: badgeInfoList.filter((b) => b.category === "role").length,
    },
    {
      value: "authority",
      label: "Authority",
      count: badgeInfoList.filter((b) => b.category === "authority").length,
    },
  ];

  const totalHolders = sumHolderCounts(
    badgeInfoList.map((b) => holderCounts[b.id as keyof typeof holderCounts]),
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Badge Management</h1>
          <p className="text-muted-foreground">
            Manage identity and role badges across the network
          </p>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-primary/10">
                <Shield className="h-5 w-5 text-primary" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Total Badges</p>
                <p className="text-2xl font-bold">{badgeInfoList.length}</p>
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
                <p className="text-sm text-muted-foreground">Total Badge Holders</p>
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
              <div className="p-2 rounded-lg bg-success/10">
                <Award className="h-5 w-5 text-success" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Role Badges</p>
                <p className="text-2xl font-bold">
                  {badgeInfoList.filter((b) => b.category === "role").length}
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
                <p className="text-sm text-muted-foreground">Authority Badges</p>
                <p className="text-2xl font-bold">
                  {badgeInfoList.filter((b) => b.category === "authority").length}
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
                placeholder="Search badges..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>

            {/* Category Filters */}
            <div className="flex items-center gap-2">
              <Badge
                variant={categoryFilter === null ? "default" : "outline"}
                className="cursor-pointer"
                onClick={() => setCategoryFilter(null)}
              >
                All ({badgeInfoList.length})
              </Badge>
              {categories.map((cat) => (
                <Badge
                  key={cat.value}
                  variant={categoryFilter === cat.value ? "default" : "outline"}
                  className="cursor-pointer"
                  onClick={() => setCategoryFilter(cat.value)}
                >
                  {cat.label} ({cat.count})
                </Badge>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Badge Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredBadges.map((badge) => {
          const CategoryIcon = getCategoryIcon(badge.category);
          const holders = holderCounts[badge.id as keyof typeof holderCounts] ?? "Unknown";
          return (
            <Card key={badge.id} className="relative overflow-hidden">
              <div
                className={`absolute top-0 left-0 right-0 h-1 ${
                  badge.category === "kyc"
                    ? "bg-info"
                    : badge.category === "role"
                      ? "bg-success"
                      : "bg-destructive"
                }`}
              />
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <div className={`p-2 rounded-lg border ${getCategoryColor(badge.category)}`}>
                      <CategoryIcon className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="text-base">{badge.name}</CardTitle>
                      <Badge variant="outline" className="text-xs mt-1">
                        ID: {badge.id}
                      </Badge>
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">{badge.description}</p>

                <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">Holders</span>
                  </div>
                  {countsLoading ? (
                    <span className="animate-pulse text-muted-foreground font-bold">—</span>
                  ) : (
                    <span className="font-bold">{holders}</span>
                  )}
                </div>

                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={() => setModalState({ badge, mode: "grant" })}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Grant
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={() => setModalState({ badge, mode: "revoke" })}
                  >
                    <Minus className="h-4 w-4 mr-1" />
                    Revoke
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {filteredBadges.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-muted-foreground">No badges found matching your criteria.</p>
          </CardContent>
        </Card>
      )}

      {/* Grant/Revoke Modal */}
      {modalState && (
        <GrantRevokeModal
          badge={modalState.badge}
          mode={modalState.mode}
          onClose={closeModal}
          onChanged={recount}
        />
      )}
    </div>
  );
}
