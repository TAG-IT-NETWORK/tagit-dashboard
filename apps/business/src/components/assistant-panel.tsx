"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  Check,
  FileSpreadsheet,
  Loader2,
  Maximize2,
  Minimize2,
  Paperclip,
  Sparkles,
  Square,
  SquarePen,
  X,
} from "lucide-react";

import {
  confirmSaleProposal,
  setUpMakeProposal,
  startMadeRun,
} from "@/app/(brand)/products/assistant-actions";
import { conversationToSend } from "@/lib/assistant/history";
import {
  cleanFileText,
  fileNameAccepted,
  MAX_FILE_BYTES,
  MAX_FILE_LINES,
  type ChatFile,
} from "@/lib/assistant/limits";
import {
  dollars,
  isMakeProposal,
  itemCount,
  readProposal,
  type MakeProposal,
  type Proposal,
  type SaleProposal,
} from "@/lib/assistant/proposal";
import { factDayWords } from "@/lib/brand-make-items";

/**
 * Ask TAG IT, the chat (Claude). The answers come from /api/assistant, which
 * reads only the signed-in brand's data and any text file the person adds. A drafted
 * change shows as a card. With confirming switched on (ASSISTANT_CONFIRM),
 * only a Manager's Confirm makes it, through the same checks as the Items
 * page; with it off, the card links to the Items page instead.
 */

const OPEN_EVENT = "tagit:ask";
const MAX_QUESTION = 2_000;

/** What the person may do with a drafted change. */
interface Access {
  manager: boolean;
  /** Confirm shows: TAG IT's switch, a Manager, and their own switch in Settings. */
  confirm: boolean;
  /** TAG IT's switch is on, so a Manager can turn Confirm on in Settings. */
  available: boolean;
}

/** Open the panel from anywhere on the page, optionally asking a question. */
export function askTagIt(question?: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { question } }));
}

const SUGGESTIONS = [
  "How did my items do this week?",
  "Which items are on sale right now?",
  "What were my last three sales?",
  "Which products are not published yet?",
];

type Status = "streaming" | "done" | "stopped" | "error";

interface Turn {
  id: number;
  question: string;
  /** The file added to this question, if any. */
  file?: ChatFile;
  answer: string;
  steps: string[];
  proposals: Proposal[];
  status: Status;
  problem: string | null;
}

const STATUS_WORDS: Record<number, string> = {
  401: "Your session ended. Sign in again.",
  403: "Ask TAG IT could not check who is asking. Reload the page and try again.",
  429: "You have asked a lot in a short time. Try again in a few minutes.",
  503: "Ask TAG IT is not switched on yet.",
};

/** Paragraphs and "- " lists; text only, never HTML. */
function AnswerText({ text }: { text: string }) {
  const blocks = text.trim().split(/\n{2,}/);
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((line) => line.trimStart().startsWith("- "))) {
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.map((line, j) => (
                <li key={j}>{line.trimStart().slice(2)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="whitespace-pre-line">
            {block}
          </p>
        );
      })}
    </div>
  );
}

const CARD_TITLE: Record<SaleProposal["intent"], string> = {
  list: "Put on sale",
  reprice: "Change the price",
  delist: "Take off sale",
};

function ProposalCard({ proposal, access }: { proposal: SaleProposal; access: Access }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <div className="rounded-xl border border-brand/30 bg-brand-soft p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-brand">Draft change</p>
      <p className="mt-1 text-sm font-semibold">{CARD_TITLE[proposal.intent]}</p>
      <dl className="mt-2 space-y-1 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Item</dt>
          <dd className="truncate text-right">
            {proposal.item} · {proposal.productName}
          </dd>
        </div>
        {proposal.currentPrice ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Price now</dt>
            <dd>{proposal.currentPrice}</dd>
          </div>
        ) : null}
        {proposal.price ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">New price</dt>
            <dd className="font-semibold">{dollars(proposal.price)}</dd>
          </div>
        ) : null}
      </dl>
      {result ? (
        <p
          role="status"
          className={`mt-3 flex items-start gap-2 text-sm ${result.ok ? "text-success" : "text-destructive"}`}
        >
          {result.ok ? <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> : null}
          {result.message}
        </p>
      ) : access.manager && access.confirm ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const answer = await confirmSaleProposal(proposal).catch(() => ({
                  ok: false,
                  message: "That could not be done just now. Nothing was changed.",
                }));
                setResult(answer);
                if (answer.ok) router.refresh();
              })
            }
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-sm font-medium text-brand-foreground hover:bg-brand/90 disabled:opacity-60"
          >
            {pending ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : null}
            Confirm
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => setDismissed(true)}
            className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted"
          >
            Not now
          </button>
        </div>
      ) : access.manager ? (
        <div className="mt-3 space-y-2">
          <Link
            href={`/products/${encodeURIComponent(proposal.productId)}/items`}
            className="inline-flex h-8 items-center rounded-lg bg-brand px-3 text-sm font-medium text-brand-foreground hover:bg-brand/90"
          >
            Open the Items page
          </Link>
          <p className="text-xs text-muted-foreground">
            Make this change there. Nothing has changed yet.
            {access.available ? (
              <>
                {" "}
                To confirm from the chat instead, turn it on in{" "}
                <Link href="/settings" className="font-medium text-brand hover:underline">
                  Settings
                </Link>
                .
              </>
            ) : null}
          </p>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          A Manager of your brand can make this change.
        </p>
      )}
    </div>
  );
}

const primaryButton =
  "inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-sm font-medium text-brand-foreground hover:bg-brand/90 disabled:opacity-60";
const quietButton =
  "inline-flex h-8 items-center rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted";

/**
 * A drafted run of new items. Items cannot be un-made, so it takes two
 * presses, each checked on the server like the Make items page: Set up the
 * run (nothing is made), then Start making.
 */
/**
 * Where one drafted run stands. Kept by the chat, not by the card: the card
 * is drawn again whenever the chat opens, and a used draft must never come
 * back looking unpressed.
 */
export interface RunProgress {
  runId: string | null;
  started: boolean;
  note: string | null;
  problem: string | null;
  dismissed: boolean;
  /** A press is waiting for its answer: no button works until it comes back. */
  busy: boolean;
}

const NO_PROGRESS: RunProgress = {
  runId: null,
  started: false,
  note: null,
  problem: null,
  dismissed: false,
  busy: false,
};

function MakeCard({
  proposal,
  access,
  progress,
  onProgress,
}: {
  proposal: MakeProposal;
  access: Access;
  progress: RunProgress;
  onProgress: (change: Partial<RunProgress>) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const { runId, started, note, problem, dismissed, busy } = progress;
  if (dismissed) return null;
  // The card is drawn again whenever the chat opens, which forgets its own
  // pending state; `busy` is kept by the chat, so a press still waiting for
  // its answer cannot be made a second time.
  const working = pending || busy;

  const count = itemCount(proposal.quantity);
  const product = encodeURIComponent(proposal.productId);
  const runPage = runId ? `/products/${product}/make/${encodeURIComponent(runId)}` : null;

  const setUp = () => {
    if (working) return;
    onProgress({ busy: true, problem: null });
    start(async () => {
      // If the answer is lost, a run may have been set up anyway (nothing is
      // made until it is started): point to the runs before a second press.
      const answer = await setUpMakeProposal(proposal).catch(() => ({
        ok: false,
        message:
          "We could not confirm that the run was set up. Nothing was made. Check the runs on the product's Make items page before pressing again.",
      }));
      if (answer.ok && "runId" in answer && typeof answer.runId === "string") {
        onProgress({ busy: false, runId: answer.runId, note: answer.message, problem: null });
      } else {
        onProgress({ busy: false, problem: answer.message });
      }
    });
  };
  const go = () => {
    if (working) return;
    onProgress({ busy: true, problem: null });
    start(async () => {
      // If the answer is lost, the run may have started anyway: never say
      // that nothing was made; point to the run page, which knows.
      const answer = await startMadeRun({ productId: proposal.productId, runId }).catch(() => ({
        ok: false,
        message:
          "We could not confirm that it started. Open the run page to check before you press Start again or set up another run.",
      }));
      if (answer.ok) {
        onProgress({ busy: false, started: true, note: answer.message, problem: null });
        router.refresh();
      } else {
        onProgress({ busy: false, problem: answer.message });
      }
    });
  };

  const facts = proposal.facts;
  return (
    <div className="rounded-xl border border-brand/30 bg-brand-soft p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-brand">
        {started ? "Run started" : runId ? "Run set up" : "Draft run"}
      </p>
      <p className="mt-1 text-sm font-semibold">Make new items</p>
      <dl className="mt-2 space-y-1 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Product</dt>
          <dd className="truncate text-right">{proposal.productName}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Items</dt>
          <dd className="text-lg font-semibold">{proposal.quantity}</dd>
        </div>
        {facts?.lot ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Lot</dt>
            <dd className="truncate text-right">{facts.lot}</dd>
          </div>
        ) : null}
        {facts?.madeOn ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Made on</dt>
            <dd>{factDayWords(facts.madeOn)}</dd>
          </div>
        ) : null}
        {facts?.bestBefore ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Best before</dt>
            <dd>{factDayWords(facts.bestBefore)}</dd>
          </div>
        ) : null}
      </dl>
      {proposal.factsLeftOut ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Lot and dates are kept only for cosmetics products, so they are left out.
        </p>
      ) : null}
      <p className="mt-2 text-xs text-muted-foreground">
        Each item gets its own tag and page. Items cannot be un-made.
      </p>
      {note ? (
        <p role="status" className="mt-3 flex items-start gap-2 text-sm text-success">
          <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          {note}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      ) : null}

      {access.manager && access.confirm ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {runId === null ? (
            <>
              <button type="button" disabled={working} onClick={setUp} className={primaryButton}>
                {working ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : null}
                Set up the run
              </button>
              <button
                type="button"
                disabled={working}
                onClick={() => onProgress({ dismissed: true })}
                className={quietButton}
              >
                Not now
              </button>
            </>
          ) : !started ? (
            <button type="button" disabled={working} onClick={go} className={primaryButton}>
              {working ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : null}
              Start making {count}
            </button>
          ) : null}
          {runPage ? (
            <Link href={runPage} className="text-sm font-medium text-brand hover:underline">
              {started ? "Follow it on the run page" : "Open the run"}
            </Link>
          ) : null}
        </div>
      ) : access.manager ? (
        <div className="mt-3 space-y-2">
          <Link href={`/products/${product}/make`} className={primaryButton}>
            Open Make items
          </Link>
          <p className="text-xs text-muted-foreground">
            Make these items there. Nothing has been made.
            {access.available ? (
              <>
                {" "}
                To set them up from the chat instead, turn it on in{" "}
                <Link href="/settings" className="font-medium text-brand hover:underline">
                  Settings
                </Link>
                .
              </>
            ) : null}
          </p>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          A Manager of your brand can make these items.
        </p>
      )}
    </div>
  );
}

/** An attached file, as a small card: on a question, or in the composer. */
function FileChip({
  file,
  lines,
  onRemove,
}: {
  file: ChatFile;
  lines: number;
  onRemove?: () => void;
}) {
  return (
    <div className="flex w-fit max-w-full items-center gap-2.5 rounded-xl border bg-card py-1.5 pl-1.5 pr-2.5 text-left">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success/10 text-success">
        <FileSpreadsheet aria-hidden className="h-4 w-4" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{file.name}</span>
        <span className="block text-xs text-muted-foreground">
          {kindOf(file.name)} · {lines} {lines === 1 ? "line" : "lines"}
        </span>
      </span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove ${file.name}`}
          onClick={onRemove}
          className="ml-1 rounded-md p-1 text-muted-foreground hover:bg-muted"
        >
          <X aria-hidden className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

/** Lines with something on them: a CSV's header counts as one. */
function linesIn(file: ChatFile): number {
  return file.text.split("\n").filter((line) => line.trim().length > 0).length;
}

function kindOf(name: string): string {
  const lower = name.toLowerCase();
  return lower.endsWith(".csv") ? "CSV" : lower.endsWith(".tsv") ? "TSV" : "Text";
}

function TurnView({
  turn,
  access,
  wide,
  runs,
  onRun,
}: {
  turn: Turn;
  access: Access;
  wide: boolean;
  runs: Record<string, RunProgress>;
  onRun: (key: string, change: Partial<RunProgress>) => void;
}) {
  return (
    <li className="space-y-3">
      <div className="ml-auto flex w-fit max-w-[85%] flex-col items-end gap-2">
        {turn.file ? <FileChip file={turn.file} lines={linesIn(turn.file)} /> : null}
        <p className="whitespace-pre-line rounded-2xl rounded-br-md bg-muted px-4 py-2.5 text-sm text-foreground">
          {turn.question}
        </p>
      </div>
      <div className="flex gap-3">
        {wide ? (
          <span className="mt-0.5 hidden h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand sm:flex">
            <Sparkles aria-hidden className="h-3.5 w-3.5" />
          </span>
        ) : null}
        <div className="min-w-0 flex-1 space-y-3">
          {turn.steps.length > 0 ? (
            <ul className="space-y-1">
              {turn.steps.map((step, i) => (
                <li key={i} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Check aria-hidden className="h-3.5 w-3.5 text-success" />
                  {step}
                </li>
              ))}
            </ul>
          ) : null}
          {turn.answer ? <AnswerText text={turn.answer} /> : null}
          {turn.status === "streaming" && !turn.answer ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              {turn.steps.length > 0 ? "Putting it together…" : "Looking at your data…"}
            </p>
          ) : null}
          {turn.proposals.map((proposal, i) =>
            isMakeProposal(proposal) ? (
              <MakeCard
                key={i}
                proposal={proposal}
                access={access}
                progress={runs[`${turn.id}:${i}`] ?? NO_PROGRESS}
                onProgress={(change) => onRun(`${turn.id}:${i}`, change)}
              />
            ) : (
              <ProposalCard key={i} proposal={proposal} access={access} />
            ),
          )}
          {turn.status === "stopped" ? (
            <p className="text-xs text-muted-foreground">Stopped.</p>
          ) : null}
          {turn.problem ? (
            <p
              role="alert"
              className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {turn.problem}
            </p>
          ) : null}
        </div>
      </div>
    </li>
  );
}

const ACCEPT = ".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain";
const FILE_HELP = `Ask TAG IT reads CSV, TSV and plain-text files up to ${Math.round(MAX_FILE_BYTES / 1000)} KB and ${MAX_FILE_LINES.toLocaleString("en-US")} lines.`;

/** Reads a file the person picked or dropped. Never throws. */
async function readPicked(picked: File): Promise<{ file: ChatFile } | { problem: string }> {
  if (!fileNameAccepted(picked.name)) {
    return { problem: `That is not a CSV, TSV or plain-text file. ${FILE_HELP}` };
  }
  // A byte-order mark and Windows line breaks are dropped, so allow a little over.
  if (picked.size > MAX_FILE_BYTES * 1.1)
    return { problem: `That file is too large. ${FILE_HELP}` };
  const raw = await picked.text().catch(() => null);
  const text = raw === null ? null : cleanFileText(raw);
  if (text === null) {
    return { problem: `That file could not be read as plain text. ${FILE_HELP}` };
  }
  return { file: { name: picked.name.trim(), text } };
}

interface ComposerProps {
  draft: string;
  onDraft: (value: string) => void;
  onSend: () => void;
  busy: boolean;
  onStop: () => void;
  attached: ChatFile | null;
  onRemoveFile: () => void;
  onPickFile: (picked: File) => void;
  fileProblem: string | null;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

/** The box at the bottom: a growing text field, add a file, send or stop. */
function Composer({
  draft,
  onDraft,
  onSend,
  busy,
  onStop,
  attached,
  onRemoveFile,
  onPickFile,
  fileProblem,
  inputRef,
}: ComposerProps) {
  const pickerRef = useRef<HTMLInputElement | null>(null);

  // The box moves (middle of a new chat, then the bottom), so it mounts
  // again; keep the cursor in it each time.
  useEffect(() => {
    inputRef.current?.focus();
  }, [inputRef]);

  useLayoutEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 208)}px`;
  }, [draft, inputRef]);

  const canSend = !busy && (draft.trim().length > 0 || attached !== null);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
    >
      <div className="rounded-3xl border bg-card shadow-sm transition focus-within:border-brand/40 focus-within:shadow-md">
        {attached ? (
          <div className="px-3 pt-3">
            <FileChip file={attached} lines={linesIn(attached)} onRemove={onRemoveFile} />
          </div>
        ) : null}
        <label htmlFor="ask-tagit" className="sr-only">
          Your question
        </label>
        <textarea
          id="ask-tagit"
          ref={inputRef}
          rows={1}
          value={draft}
          maxLength={MAX_QUESTION}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (canSend) onSend();
            }
          }}
          placeholder={
            attached ? "Ask about this file" : "Ask about your products, items, sales or taps"
          }
          className="block max-h-52 min-h-[52px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-base outline-none placeholder:text-muted-foreground sm:text-[15px]"
        />
        <div className="flex items-center justify-between px-2.5 pb-2.5">
          <button
            type="button"
            aria-label="Add a file"
            title="Add a CSV or text file"
            onClick={() => pickerRef.current?.click()}
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Paperclip aria-hidden className="h-[18px] w-[18px]" />
          </button>
          <input
            ref={pickerRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            tabIndex={-1}
            onChange={(event) => {
              const picked = event.target.files?.[0];
              event.target.value = "";
              if (picked) onPickFile(picked);
            }}
          />
          {busy ? (
            <button
              type="button"
              aria-label="Stop"
              onClick={onStop}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-foreground text-background hover:bg-foreground/85"
            >
              <Square aria-hidden className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Ask"
              disabled={!canSend}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-brand-foreground hover:bg-brand/90 disabled:bg-muted disabled:text-muted-foreground"
            >
              <ArrowUp aria-hidden className="h-[18px] w-[18px]" />
            </button>
          )}
        </div>
      </div>
      {fileProblem ? (
        <p role="alert" className="mt-2 px-2 text-xs text-destructive">
          {fileProblem}
        </p>
      ) : null}
      <p className="mt-2 px-2 text-center text-[11px] text-muted-foreground">
        {attached
          ? "The file is read to answer you; TAG IT does not keep it. Leave out customer names and contact details."
          : "Powered by Claude. Answers can be wrong; nothing changes unless a Manager confirms."}
      </p>
    </form>
  );
}

type View = "full" | "side";
const VIEW_KEY = "tagit:ask-view";

/**
 * The top-bar button and the chat. Rendered by the app shell only when the
 * server has the assistant switched on. It opens full screen, like a chat
 * app, with the question box at the bottom; it can dock to the side instead,
 * so the page stays in view. A file can be added with the clip or dropped in.
 */
export function AssistantPanel({ manager, confirm, available }: Access) {
  const access: Access = { manager, confirm, available };
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("full");
  const [turns, setTurns] = useState<Turn[]>([]);
  // Where each drafted run stands, by "turn:card", for as long as the chat lasts.
  const [runs, setRuns] = useState<Record<string, RunProgress>>({});
  const onRun = useCallback((key: string, change: Partial<RunProgress>) => {
    setRuns((all) => ({ ...all, [key]: { ...(all[key] ?? NO_PROGRESS), ...change } }));
  }, []);
  const [draft, setDraft] = useState("");
  const [attached, setAttached] = useState<ChatFile | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const turnsRef = useRef<Turn[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const nextId = useRef(1);

  turnsRef.current = turns;
  const busy = turns.some((t) => t.status === "streaming");

  useEffect(() => {
    setMounted(true);
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (saved === "full" || saved === "side") setView(saved);
    } catch {
      // No storage in this browser: full screen it is.
    }
  }, []);

  const changeView = useCallback((next: View) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Remembering is a convenience only.
    }
  }, []);

  const update = useCallback((id: number, change: (turn: Turn) => Turn) => {
    setTurns((all) => all.map((t) => (t.id === id ? change(t) : t)));
  }, []);

  const pickFile = useCallback(async (picked: File) => {
    const read = await readPicked(picked);
    if ("problem" in read) {
      setFileProblem(read.problem);
      return;
    }
    setFileProblem(null);
    setAttached(read.file);
    inputRef.current?.focus();
  }, []);

  const ask = useCallback(
    async (raw: string, file?: ChatFile) => {
      const typed = raw.trim().slice(0, MAX_QUESTION);
      const question = typed || (file ? "Take a look at this file." : "");
      if (!question || turnsRef.current.some((t) => t.status === "streaming")) return;
      const id = nextId.current++;
      const messages = conversationToSend(
        turnsRef.current
          .filter((t) => t.status === "done")
          .map((t) => ({ question: t.question, answer: t.answer, file: t.file })),
        question,
        file,
      );
      setTurns((all) => [
        ...all,
        {
          id,
          question,
          file,
          answer: "",
          steps: [],
          proposals: [],
          status: "streaming",
          problem: null,
        },
      ]);
      setDraft("");
      setAttached(null);
      setFileProblem(null);
      const controller = new AbortController();
      abortRef.current = controller;
      let ended = false;
      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messages }),
          signal: controller.signal,
        });
        if (!res.ok || res.body === null) {
          update(id, (t) => ({
            ...t,
            status: "error",
            problem:
              STATUS_WORDS[res.status] ??
              "Ask TAG IT could not answer just now. Try again in a moment.",
          }));
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            let event: { t?: unknown; v?: unknown };
            try {
              event = JSON.parse(line) as { t?: unknown; v?: unknown };
            } catch {
              continue;
            }
            if (event.t === "text" && typeof event.v === "string") {
              const text = event.v;
              update(id, (t) => ({ ...t, answer: t.answer + text }));
            } else if (event.t === "step" && typeof event.v === "string") {
              const step = event.v;
              update(id, (t) => ({ ...t, steps: [...t.steps, step] }));
            } else if (event.t === "proposal") {
              const proposal = readProposal(event.v);
              if (proposal !== null) {
                update(id, (t) => ({ ...t, proposals: [...t.proposals, proposal] }));
              }
            } else if (event.t === "error" && typeof event.v === "string") {
              const problem = event.v;
              ended = true;
              update(id, (t) => ({ ...t, status: "error", problem }));
            } else if (event.t === "done") {
              ended = true;
              update(id, (t) => ({ ...t, status: "done" }));
            }
          }
        }
        if (!ended) {
          update(id, (t) => ({
            ...t,
            status: "error",
            problem: "The answer stopped early. Try again.",
          }));
        }
      } catch {
        update(id, (t) =>
          controller.signal.aborted
            ? { ...t, status: "stopped" }
            : {
                ...t,
                status: "error",
                problem: "Ask TAG IT could not be reached. Check your connection and try again.",
              },
        );
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [update],
  );

  // Open from anywhere (the home page card), and Cmd/Ctrl+K.
  useEffect(() => {
    const onAsk = (event: Event) => {
      setOpen(true);
      const question = (event as CustomEvent<{ question?: string }>).detail?.question;
      if (question) void ask(question);
    };
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((was) => !was);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener(OPEN_EVENT, onAsk);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_EVENT, onAsk);
      window.removeEventListener("keydown", onKey);
    };
  }, [ask]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open, view]);

  // Full screen covers the page, so going to another page (a link on a card,
  // the sidebar) closes it; the chat is kept for when it opens again. Docked
  // to the side, it stays open beside the new page.
  const pathname = usePathname();
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    if (viewRef.current === "full") setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns]);

  const newChat = () => {
    abortRef.current?.abort();
    setTurns([]);
    setRuns({});
    setDraft("");
    setAttached(null);
    setFileProblem(null);
    // After React has drawn the new chat, whichever box it shows.
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const full = view === "full";
  const empty = turns.length === 0;
  const composer = (
    <Composer
      draft={draft}
      onDraft={setDraft}
      onSend={() => void ask(draft, attached ?? undefined)}
      busy={busy}
      onStop={() => abortRef.current?.abort()}
      attached={attached}
      onRemoveFile={() => setAttached(null)}
      onPickFile={(picked) => void pickFile(picked)}
      fileProblem={fileProblem}
      inputRef={inputRef}
    />
  );
  const headerButton =
    "flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground";

  const panel = open ? (
    <div
      role="dialog"
      aria-label="Ask TAG IT"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragging(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(false);
        const picked = event.dataTransfer.files[0];
        if (picked) void pickFile(picked);
      }}
      className={
        full
          ? "fixed inset-0 z-50 flex flex-col bg-card lg:left-64 lg:border-l"
          : "fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l bg-card shadow-2xl sm:w-[460px]"
      }
    >
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4">
        <p className="flex items-center gap-2 font-semibold">
          <Sparkles aria-hidden className="h-4 w-4 text-brand" /> Ask TAG IT
        </p>
        <div className="flex items-center gap-0.5">
          {empty ? null : (
            <button
              type="button"
              aria-label="New chat"
              title="New chat"
              onClick={newChat}
              className={headerButton}
            >
              <SquarePen aria-hidden className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            aria-label={full ? "Dock to the side" : "Full screen"}
            title={full ? "Dock to the side" : "Full screen"}
            onClick={() => changeView(full ? "side" : "full")}
            className={`${headerButton} hidden sm:flex`}
          >
            {full ? (
              <Minimize2 aria-hidden className="h-4 w-4" />
            ) : (
              <Maximize2 aria-hidden className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            aria-label="Close Ask TAG IT"
            title="Close"
            onClick={() => setOpen(false)}
            className={headerButton}
          >
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
      </div>

      {empty && full ? (
        // A new chat, full screen: the question box in the middle, like a chat app.
        <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-10">
          <div className="w-full max-w-2xl">
            <div className="mb-7 text-center">
              <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">
                <Sparkles aria-hidden className="h-6 w-6" />
              </span>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                What can I help with?
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Ask about your products, items, sales and taps, or add a CSV file. Answers come from
                your brand&apos;s own data.
              </p>
            </div>
            {composer}
            <ul className="mt-5 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => void ask(s)}
                    className="rounded-full border bg-card px-3.5 py-1.5 text-sm text-foreground/80 hover:bg-muted hover:text-foreground"
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <>
          <div ref={logRef} className="flex-1 overflow-y-auto" aria-live="polite">
            <div className={full ? "mx-auto max-w-3xl px-4 py-8 sm:px-6" : "px-5 py-4"}>
              {empty ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Answers from your brand&apos;s own data. It can draft a change; a Manager
                    confirms it. Try one of these:
                  </p>
                  <ul className="space-y-2">
                    {SUGGESTIONS.map((s) => (
                      <li key={s}>
                        <button
                          type="button"
                          onClick={() => void ask(s)}
                          className="w-full rounded-xl border bg-card px-3 py-2 text-left text-sm hover:bg-muted"
                        >
                          {s}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <ul className="space-y-8">
                  {turns.map((turn) => (
                    <TurnView
                      key={turn.id}
                      turn={turn}
                      access={access}
                      wide={full}
                      runs={runs}
                      onRun={onRun}
                    />
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div className={full ? "mx-auto w-full max-w-3xl px-4 pb-4 sm:px-6" : "px-3 pb-3"}>
            {composer}
          </div>
        </>
      )}

      {dragging ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-brand-soft/80">
          <p className="rounded-2xl border-2 border-dashed border-brand bg-card px-6 py-4 text-sm font-medium text-brand">
            Drop a CSV or text file to add it
          </p>
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((was) => !was)}
        aria-label="Ask TAG IT"
        aria-expanded={open}
        className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-brand px-3 text-sm font-medium text-brand-foreground hover:bg-brand/90"
      >
        <Sparkles aria-hidden className="h-4 w-4" />
        <span className="hidden sm:inline">Ask TAG IT</span>
        <kbd className="hidden rounded bg-brand-foreground/20 px-1.5 text-[11px] font-medium lg:inline">
          ⌘K
        </kbd>
      </button>
      {mounted && panel ? createPortal(panel, document.body) : null}
    </>
  );
}

/** The home page card: a few questions that open the panel and ask. */
export function AskSuggestions() {
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {SUGGESTIONS.map((s) => (
        <li key={s}>
          <button
            type="button"
            onClick={() => askTagIt(s)}
            className="flex w-full items-center gap-2 rounded-xl border bg-card px-3 py-2.5 text-left text-sm hover:bg-muted"
          >
            <Sparkles aria-hidden className="h-4 w-4 shrink-0 text-brand" />
            {s}
          </button>
        </li>
      ))}
    </ul>
  );
}
