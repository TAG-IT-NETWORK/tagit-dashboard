"use client";

import { AlertCircle, CheckCircle, Loader2 } from "lucide-react";
import { errorNames, getExplorerTxUrl } from "@tagit/contracts";

/** What a hook that sends a request to a contract returns about it. */
export interface RequestState {
  hash?: `0x${string}`;
  isPending: boolean;
  isConfirming: boolean;
  isSuccess: boolean;
  error: Error | null;
}

interface RequestStatusProps {
  request: RequestState;
  chainId: number;
  /** What to say once the chain has confirmed it. */
  done: string;
  /** Why the contract may refuse it, in plain words. */
  why: string;
}

/**
 * How a request ended that did not succeed. Only "unreadable" leaves open whether
 * something changed: it was sent, and the answer could not be read.
 *
 * Not `parseContractError`: that looks at the error alone, and what an error means
 * depends on whether the request had been sent.
 */
export function failureOf({
  hash,
  error,
}: RequestState): "cancelled" | "no-wallet" | "refused" | "unreadable" | "not-sent" | null {
  if (!error) return null;
  const names = errorNames(error);
  if (names.includes("UserRejectedRequestError")) return "cancelled";
  if (names.includes("ConnectorNotConnectedError")) return "no-wallet";
  if (
    names.includes("ExecutionRevertedError") ||
    names.includes("ContractFunctionRevertedError") ||
    // viem names all its errors. A nameless one after sending is wagmi's own, for
    // a refusal it found no reason for.
    (hash && error.name === "Error")
  )
    return "refused";
  return hash ? "unreadable" : "not-sent";
}

/**
 * Why a request did not happen, in plain words. It says "nothing changed" only
 * when that is known.
 */
export function explainFailure(request: RequestState, why: string): string {
  const { hash, error } = request;
  switch (failureOf(request)) {
    case null:
      return "";
    case "cancelled":
      return "You cancelled this in your wallet. Nothing changed.";
    case "no-wallet":
      return "No wallet is connected, so nothing was sent. Connect one and try again.";
    case "refused": {
      const by = hash ? "The contract refused this." : "This was refused before it was sent.";
      return `${by} Nothing changed. ${why}`;
    }
    case "unreadable":
      return "This was sent, but the result could not be read. Check the transaction before you try again.";
    case "not-sent": {
      const reason = error && "shortMessage" in error ? String(error.shortMessage) : error?.message;
      return `This did not go through. ${reason}`;
    }
  }
}

/**
 * Where a request stands, from the wallet to the chain's answer. Shows nothing
 * before the first click.
 */
export function RequestStatus({ request, chainId, done, why }: RequestStatusProps) {
  const { hash, isPending, isConfirming, isSuccess, error } = request;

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
          {explainFailure(request, why)}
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
          {done}
          {transaction}
        </div>
      </div>
    );

  return null;
}

interface ChangeStatusProps {
  action: "grant" | "revoke";
  what: "badge" | "capability";
  /** What the grant or revoke hook returned. */
  change: RequestState;
  chainId: number;
}

/** Where a grant or revoke of a badge or capability stands. */
export function ChangeStatus({ action, what, change, chainId }: ChangeStatusProps) {
  const why =
    action === "revoke"
      ? "Your wallet may not be allowed to do it, or the user does not have it."
      : what === "badge"
        ? "Your wallet may not be allowed to do it, or the user already has it."
        : "Your wallet may not be allowed to do it.";
  return (
    <RequestStatus
      request={change}
      chainId={chainId}
      done={action === "grant" ? "Grant confirmed." : "Revoke confirmed."}
      why={why}
    />
  );
}
