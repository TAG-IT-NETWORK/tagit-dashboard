"use client";

import { useState, useEffect } from "react";
import { getAddress } from "viem";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Input,
  Label,
} from "@tagit/ui";
import { useClaim } from "@tagit/contracts";
import { useChainId } from "wagmi";
import { Loader2, AlertCircle, ArrowRightLeft } from "lucide-react";
import { RequestStatus } from "@/components/change-status";
import { ITEM_REQUESTS } from "@/lib/item-requests";

interface TransferModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tokenId: bigint;
  onSuccess?: () => void;
}

export function TransferModal({ open, onOpenChange, tokenId, onSuccess }: TransferModalProps) {
  const chainId = useChainId();
  const [recipient, setRecipient] = useState("");
  const [addressError, setAddressError] = useState<string | null>(null);
  const [validatedAddress, setValidatedAddress] = useState<`0x${string}` | null>(null);

  const request = useClaim();
  const { claim, isPending, isConfirming, isSuccess } = request;

  // Validate address on input change
  useEffect(() => {
    if (!recipient) {
      setValidatedAddress(null);
      setAddressError(null);
      return;
    }
    try {
      const checksummed = getAddress(recipient);
      setValidatedAddress(checksummed);
      setAddressError(null);
    } catch {
      setValidatedAddress(null);
      setAddressError("Invalid Ethereum address");
    }
  }, [recipient]);

  // Call onSuccess when transaction succeeds
  useEffect(() => {
    if (isSuccess) {
      onSuccess?.();
    }
  }, [isSuccess, onSuccess]);

  const handleTransfer = () => {
    if (!validatedAddress) return;
    claim(tokenId, validatedAddress);
  };

  // Reset when modal opens
  useEffect(() => {
    if (open) {
      setRecipient("");
      setValidatedAddress(null);
      setAddressError(null);
    }
  }, [open]);

  const isBusy = isPending || isConfirming;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowRightLeft className="h-5 w-5" />
            Transfer Asset #{tokenId.toString()}
          </DialogTitle>
          <DialogDescription>
            Transfer ownership of this asset to a new address. This will call{" "}
            <code className="text-xs">claim(tokenId, newOwner)</code> on-chain.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Recipient Address Input */}
          <div className="space-y-2">
            <Label htmlFor="recipient">Recipient Address</Label>
            <Input
              id="recipient"
              placeholder="0x..."
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              className="font-mono"
              disabled={isBusy || isSuccess}
            />
            {addressError && (
              <p className="text-sm text-destructive flex items-center gap-1">
                <AlertCircle className="h-3 w-3" />
                {addressError}
              </p>
            )}
          </div>

          <RequestStatus request={request} chainId={chainId} {...ITEM_REQUESTS.claim} />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {isSuccess ? "Close" : "Cancel"}
          </Button>
          {!isSuccess && (
            <Button onClick={handleTransfer} disabled={!validatedAddress || isBusy}>
              {isBusy ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Transferring...
                </>
              ) : (
                "Transfer"
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
