"use client";

import { AlertCircle, CheckCircle, Loader2 } from "lucide-react";
import { getExplorerTxUrl } from "@tagit/contracts";

interface ChangeStatusProps {
  action: "grant" | "revoke";
  what: "badge" | "capability";
  /** What the grant or revoke hook returned. */
  change: {
    hash?: `0x${string}`;
    isPending: boolean;
    isConfirming: boolean;
    isSuccess: boolean;
    error: Error | null;
  };
  chainId: number;
}

/** The names of an error and of everything behind it. */
function namesOf(error: unknown): string[] {
  const names: string[] = [];
  for (let e = error; e instanceof Error; e = e.cause) names.push(e.name);
  return names;
}

/**
 * Why a grant or revoke did not happen, in plain words. It says "nothing
 * changed" only when that is known.
 *
 * Not `parseContractError`: that calls any message with the word "chain" in it a
 * wrong-network error, and the messages here normally name the chain.
 */
function explain({ action, what, change }: ChangeStatusProps, error: Error): string {
  const names = namesOf(error);
  if (names.includes("UserRejectedRequestError"))
    return "You cancelled this in your wallet. Nothing changed.";
  if (names.includes("ConnectorNotConnectedError"))
    return "No wallet is connected, so nothing was sent. Connect one and try again.";

  const refused =
    names.includes("ExecutionRevertedError") ||
    names.includes("ContractFunctionRevertedError") ||
    // viem names all its errors. A nameless one after sending is wagmi's own, for
    // a refusal it found no reason for.
    (!!change.hash && error.name === "Error");
  if (refused) {
    const by = change.hash ? "The contract refused this." : "This was refused before it was sent.";
    const why =
      action === "revoke"
        ? "Your wallet may not be allowed to do it, or the user does not have it."
        : what === "badge"
          ? "Your wallet may not be allowed to do it, or the user already has it."
          : "Your wallet may not be allowed to do it.";
    return `${by} Nothing changed. ${why}`;
  }

  if (change.hash)
    return "This was sent, but the result could not be read. Check the transaction before you try again.";
  const reason = "shortMessage" in error ? String(error.shortMessage) : error.message;
  return `This did not go through. ${reason}`;
}

/**
 * Where a grant or revoke stands, from the wallet to the chain's answer. Shows
 * nothing before the first click.
 */
export function ChangeStatus(props: ChangeStatusProps) {
  const { action, change, chainId } = props;
  const { hash, isPending, isConfirming, isSuccess, error } = change;

  const transaction = hash && (
    <a
      href={getExplorerTxUrl(chainId, hash)}
      target="_blank"
      rel="noopener noreferrer"
      className="block text-xs text-primary hover:underline"
    >
      View transaction
    </a>
  );

  if (isPending || isConfirming)
    return (
      <div role="status" className="flex items-center gap-2 p-3 rounded-lg bg-info/10 text-info">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        <div className="text-sm">
          {isPending
            ? "Waiting for your wallet..."
            : "Sent. Waiting for the network to confirm it..."}
          {transaction}
        </div>
      </div>
    );

  if (error)
    return (
      <div
        role="alert"
        className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 text-destructive"
      >
        <AlertCircle className="h-4 w-4 shrink-0" />
        <div className="text-sm">
          {explain(props, error)}
          {transaction}
        </div>
      </div>
    );

  if (isSuccess)
    return (
      <div
        role="status"
        className="flex items-center gap-2 p-3 rounded-lg bg-success/10 text-success"
      >
        <CheckCircle className="h-4 w-4 shrink-0" />
        <div className="text-sm">
          {action === "grant" ? "Grant confirmed." : "Revoke confirmed."}
          {transaction}
        </div>
      </div>
    );

  return null;
}
