"use client";

import { useId, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@tagit/ui";
import { AlertTriangle, HandHelping, Loader2 } from "lucide-react";

import {
  approveAnswer,
  reasonLabel,
  reportLabel,
  warningFor,
  type Answer,
  type ClearRequest,
} from "@/lib/lifecycle/clear-requests";
import { upstreamErrorMessage } from "@/lib/upstream-error";
import { useClearRequests, when } from "./clear-request-list";

/**
 * On an item's Resolve page: the owner's request to clear the report, and the
 * brand's answer (SEC-RESET-002 section 11, flow B).
 *
 * Approve is one of the existing two approvals, and the item can only go back
 * to who holds it now: there is no field for an owner here, on purpose. When
 * the report said stolen, or nothing says why, Approve stays off until staff
 * tick that they asked their own customer; the server holds to the same.
 *
 * A report can be cleared some other way (the Assets page, another approver)
 * while the request is still open. It is then over: no buttons. The server
 * refuses an answer too, and ends the request by itself.
 */
export function ClearRequestPanel({
  tokenId,
  reported,
  approvals,
  onChanged,
}: {
  tokenId: string;
  /** The registry says the item is reported now. When not, there is nothing to answer. */
  reported: boolean;
  /** Approvals already on record for this item. */
  approvals: number;
  onChanged: () => void;
}) {
  const { requests, error, reload } = useClearRequests(tokenId);
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  /**
   * The request the tick was made for, and the one a decline is being written
   * for: neither ever carries over to a later request.
   */
  const [askedFor, setAskedFor] = useState<string | null>(null);
  const [decline, setDecline] = useState<{ id: string; why: string } | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const ids = useId();

  if (error !== null) {
    return (
      <Card className="border-destructive">
        <CardContent className="pt-6">
          <p role="alert" className="text-sm text-destructive">
            It could not be checked whether the owner asked to clear this report. {error}
          </p>
        </CardContent>
      </Card>
    );
  }
  const latest = requests?.[0];
  if (latest === undefined) return null;
  const unanswered = latest.status === "open";
  const open = unanswered && reported;
  const warning = warningFor(latest);
  const asked = askedFor === latest.id;
  const declining = decline?.id === latest.id;
  const why = declining ? decline.why : "";

  const send = async (kind: "approve" | "decline", payload: object) => {
    if (busy !== null) return;
    setBusy(kind);
    setAnswer(null);
    let result: Answer;
    try {
      const res = await fetch(`/api/catalog-proxy/clear-requests/${latest.id}/${kind}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as unknown;
      if (kind === "approve") result = approveAnswer(res.ok, res.status, body);
      else if (res.ok)
        result = {
          tone: "good",
          text: "Declined. The owner sees that in the app; the item stays reported.",
        };
      else result = { tone: "bad", text: upstreamErrorMessage(body, res.status, "Decline") };
    } catch {
      result =
        kind === "approve"
          ? approveAnswer(false, 0, null)
          : {
              tone: "bad",
              text: "No answer from the server. Reload this page to see if it was stored.",
            };
    }
    setAnswer(result);
    setBusy(null);
    await reload();
    onChanged();
  };

  return (
    <Card className={open ? "border-2 border-warning" : ""}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HandHelping className="h-5 w-5 text-warning" />
          {open ? "The owner asks to clear this report" : "The owner's last request"}
        </CardTitle>
        {open ? (
          <CardDescription>
            They tapped the item&apos;s own tag and confirmed on their phone. If you approve, the
            item goes back to the owner it has now, and to nobody else.
          </CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        <Facts request={latest} over={unanswered && !reported} />

        {open && warning !== null ? (
          <div
            role="alert"
            className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="space-y-2 text-sm">
              <p className="text-destructive">{warning}</p>
              <label htmlFor={`${ids}-asked`} className="flex items-start gap-2">
                <input
                  id={`${ids}-asked`}
                  type="checkbox"
                  className="mt-1"
                  checked={asked}
                  disabled={busy !== null}
                  onChange={(e) => setAskedFor(e.target.checked ? latest.id : null)}
                />
                I confirmed this with our customer, through our own channel.
              </label>
            </div>
          </div>
        ) : null}

        {open && !declining ? (
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy !== null || (warning !== null && !asked)}
              onClick={() => void send("approve", { customerConfirmed: warning !== null && asked })}
            >
              {busy === "approve" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Approve ({Math.min(approvals, 2)} of 2 so far)
            </Button>
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => setDecline({ id: latest.id, why: "" })}
            >
              Decline
            </Button>
          </div>
        ) : null}

        {open && declining ? (
          <div className="space-y-2">
            <label htmlFor={`${ids}-why`} className="text-sm font-medium">
              Why? Only staff see this.
            </label>
            <p className="text-xs text-muted-foreground">
              This is kept for good. Leave out names, addresses and phone numbers.
            </p>
            <textarea
              id={`${ids}-why`}
              value={why}
              maxLength={500}
              onChange={(e) => setDecline({ id: latest.id, why: e.target.value })}
              className="min-h-[80px] w-full resize-none rounded-md border bg-background p-3 text-sm"
            />
            {approvals > 0 ? (
              <p className="text-xs text-warning">
                An approval is already on record for this item. Declining does not take it back.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="destructive"
                disabled={busy !== null || why.trim() === ""}
                onClick={() => void send("decline", { reason: why.trim() })}
              >
                {busy === "decline" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Decline the request
              </Button>
              <Button variant="outline" disabled={busy !== null} onClick={() => setDecline(null)}>
                Back
              </Button>
            </div>
          </div>
        ) : null}

        {answer !== null ? (
          <p
            role="status"
            className={`text-sm ${answer.tone === "good" ? "text-success" : "text-destructive"}`}
          >
            {answer.text}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

const STATUS: Record<ClearRequest["status"], string> = {
  open: "Waiting for your answer",
  cleared: "Cleared",
  declined: "Declined",
  closed: "Closed: it no longer applied",
};

/** Open on record, about a report that is over. The server ends it within a quarter of an hour. */
const OVER =
  "Nothing to answer: the item is no longer reported. This request closes by itself within about 15 minutes.";

function Facts({ request, over }: { request: ClearRequest; over: boolean }) {
  const rows: Array<[string, React.ReactNode]> = [
    ["Owner says", reasonLabel(request.reason)],
    ["Owner tapped the tag", when(request.tappedAt)],
    [
      "Reported as",
      <span key="r" className="inline-flex flex-wrap items-center gap-2">
        {request.report.kind === "stolen" ? (
          <Badge variant="destructive">Stolen</Badge>
        ) : (
          reportLabel(request.report.kind)
        )}
        {request.report.at ? (
          <span className="text-muted-foreground">{when(request.report.at)}</span>
        ) : null}
      </span>,
    ],
    ["Status", over ? OVER : STATUS[request.status]],
  ];
  if (request.decision) {
    rows.push(["Answered by", `${request.decision.actor}, ${when(request.decision.at)}`]);
    if (request.decision.reason) rows.push(["Reason given", request.decision.reason]);
  }
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
