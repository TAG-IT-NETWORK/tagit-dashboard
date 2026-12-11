"use client";

import { Badge } from "./badge";
import { cn } from "../lib/utils";
import { Clock, Play, CheckCircle, XCircle, Timer, Rocket, Ban } from "lucide-react";

export type ProposalState =
  | "PENDING"
  | "ACTIVE"
  | "CANCELED"
  | "DEFEATED"
  | "SUCCEEDED"
  | "QUEUED"
  | "EXPIRED"
  | "EXECUTED";

const stateConfig: Record<ProposalState, { label: string; className: string; icon: typeof Clock }> =
  {
    PENDING: {
      label: "Pending",
      className: "bg-muted text-muted-foreground border-border",
      icon: Clock,
    },
    ACTIVE: {
      label: "Active",
      className: "bg-info/10 text-info border-info/20",
      icon: Play,
    },
    CANCELED: {
      label: "Canceled",
      className: "bg-muted text-muted-foreground border-border",
      icon: Ban,
    },
    DEFEATED: {
      label: "Defeated",
      className: "bg-destructive/10 text-destructive border-destructive/20",
      icon: XCircle,
    },
    SUCCEEDED: {
      label: "Succeeded",
      className: "bg-success/10 text-success border-success/20",
      icon: CheckCircle,
    },
    QUEUED: {
      label: "Queued",
      className: "bg-warning/10 text-warning border-warning/20",
      icon: Timer,
    },
    EXPIRED: {
      label: "Expired",
      className: "bg-warning/10 text-warning border-warning/20",
      icon: Clock,
    },
    EXECUTED: {
      label: "Executed",
      className: "bg-highlight/10 text-highlight border-highlight/20",
      icon: Rocket,
    },
  };

export interface ProposalStateBadgeProps {
  state: ProposalState | number;
  showIcon?: boolean;
  className?: string;
}

const stateFromNumber: ProposalState[] = [
  "PENDING",
  "ACTIVE",
  "CANCELED",
  "DEFEATED",
  "SUCCEEDED",
  "QUEUED",
  "EXPIRED",
  "EXECUTED",
];

export function ProposalStateBadge({ state, showIcon = true, className }: ProposalStateBadgeProps) {
  const stateKey: ProposalState =
    typeof state === "number" ? (stateFromNumber[state] ?? "PENDING") : state;

  const config = stateConfig[stateKey] ?? stateConfig.PENDING;
  const Icon = config.icon;

  return (
    <Badge variant="outline" className={cn(config.className, className)}>
      {showIcon && <Icon className="h-3 w-3 mr-1" />}
      {config.label}
    </Badge>
  );
}

export function getProposalStateLabel(state: ProposalState | number): string {
  const key = typeof state === "number" ? (stateFromNumber[state] ?? "PENDING") : state;
  return stateConfig[key]?.label ?? "Unknown";
}
