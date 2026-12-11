"use client";

/**
 * Wizard step 3 — binding handoff + label export (META-T34, ADMIN-UX-1). The download is
 * a plain navigation to the export proxy (attachment Content-Disposition);
 * the CSV itself is rendered upstream (tokenId,tagUid,serial,verifyUrl —
 * every cell quoted + formula-neutralized, REQ-S-29 export guard).
 */

import { Button } from "@tagit/ui";
import { CheckCircle2, Download, ExternalLink } from "lucide-react";

import { NextStep } from "@/components/next-step";
import { FORMULA_GUARD_EXPORT_COPY, basescanTxUrl } from "@/lib/catalog/batch-logic";
import type { BatchDto, BatchProgress } from "@/lib/catalog/batch-types";

interface StepExportProps {
  templateId: string;
  batch: BatchDto;
  progress: BatchProgress | null;
}

export function StepExport({ templateId, batch, progress }: StepExportProps) {
  const minted = progress?.minted ?? batch.size;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm">
        <CheckCircle2 className="h-4 w-4 text-green-500" />
        <span>
          {minted} token{minted === 1 ? "" : "s"} minted
          {batch.tokenStart !== null && batch.tokenEnd !== null && (
            <span className="font-mono text-xs text-muted-foreground">
              {" "}
              (#{batch.tokenStart}–#{batch.tokenEnd})
            </span>
          )}
        </span>
        {batch.txHash && (
          <a
            href={basescanTxUrl(batch.txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground hover:text-foreground"
          >
            tx
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      {/* ADMIN-UX-1: binding is the next step, so it is the big button. The
          station lives under the wizard route (META-T35, /batch/bind). */}
      <NextStep
        id="bind"
        title="Next: attach a tag to each item"
        detail="The items stay without a tag until each one is bound at the binding station. Activate & list comes after, on the same screen."
        action="Open the binding station"
        href={`/catalog/${templateId}/batch/bind?batch=${batch.id}`}
      />

      <div className="space-y-2">
        <Button asChild variant="outline">
          <a href={`/api/catalog-proxy/batches/${batch.id}/export.csv`} download>
            <Download className="h-4 w-4 mr-2" />
            Download labels CSV
          </a>
        </Button>
        <p className="text-xs text-muted-foreground">
          Columns: <span className="font-mono">tokenId,tagUid,serial,verifyUrl</span> — one row per
          minted token, ready for the label printer.
        </p>
        <p className="text-xs text-muted-foreground">{FORMULA_GUARD_EXPORT_COPY}</p>
      </div>
    </div>
  );
}
