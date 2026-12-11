"use client";

import { useActionState, useState } from "react";
import { Button, Input, Label } from "@tagit/ui";

import { reportItem, type ReportState } from "@/app/(brand)/products/report-actions";
import { REPORT_NOTE_MAX, REPORT_REASONS, reasonWords } from "@/lib/brand-reporting";

const NOTHING: ReportState = { problem: null, reason: "", note: "", at: 0 };

/**
 * One item: report it as lost, stolen or damaged. Shown to a Manager, for an
 * item that has its tag and has not been sold. Closed until it is opened, and
 * it stays open while there is a refusal to read.
 *
 * The fields are the browser's own, started from what the last answer handed
 * back (`key` restarts the form on every answer). A browser clears a form
 * once its action has run; this way the reason and the note are still there
 * after a refusal, and the tick is asked for again on every try.
 */
export function ItemReportForm({
  productId,
  after,
  item,
}: {
  productId: string;
  after: string | null;
  item: string;
}) {
  const [state, action, pending] = useActionState(reportItem, NOTHING);
  const [open, setOpen] = useState(false);
  const reasonId = `report-reason-${item}`;
  const noteId = `report-note-${item}`;
  const tickId = `report-understood-${item}`;
  return (
    <details
      className="w-full text-sm"
      open={open || state.problem !== null}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      data-report-item={item}
    >
      <summary className="cursor-pointer underline">Report this item</summary>
      <form key={state.at} action={action} className="mt-3 space-y-3">
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="item" value={item} />
        {after !== null ? <input type="hidden" name="after" value={after} /> : null}
        <p className="text-muted-foreground">
          Use this when the item is lost, stolen or damaged. It is marked as reported and taken off
          sale, and anyone who taps it is told.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={reasonId}>What happened</Label>
            <select
              id={reasonId}
              name="reason"
              required
              defaultValue={state.reason}
              className="block h-10 rounded-md border bg-background px-3 text-sm"
            >
              <option value="" disabled>
                Choose…
              </option>
              {REPORT_REASONS.map((value) => (
                <option key={value} value={value}>
                  {reasonWords(value)}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor={noteId}>Note for TAG IT (optional)</Label>
            <Input
              id={noteId}
              name="note"
              defaultValue={state.note}
              maxLength={REPORT_NOTE_MAX}
              autoComplete="off"
            />
          </div>
        </div>
        <div className="flex items-start gap-2">
          <input
            id={tickId}
            type="checkbox"
            name="understood"
            value="yes"
            required
            className="mt-0.5 h-4 w-4"
          />
          <label htmlFor={tickId}>
            I understand that my brand cannot undo this. Only TAG IT can clear a report.
          </label>
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Reporting…" : "Report this item"}
        </Button>
        {state.problem ? (
          <p role="alert" className="text-sm text-destructive">
            {state.problem}
          </p>
        ) : null}
      </form>
    </details>
  );
}
