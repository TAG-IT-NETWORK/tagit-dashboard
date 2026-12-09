"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, Check, Loader2, Sparkles, Square, X } from "lucide-react";

import { confirmSaleProposal } from "@/app/(brand)/products/assistant-actions";
import { conversationToSend } from "@/lib/assistant/history";
import { dollars, type SaleProposal } from "@/lib/assistant/proposal";

/**
 * Ask TAG IT, the chat panel (Claude). The answers come from
 * /api/assistant, which reads only the signed-in brand's data. A drafted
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
  answer: string;
  steps: string[];
  proposals: SaleProposal[];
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
          className={`mt-3 flex items-start gap-2 text-sm ${result.ok ? "text-emerald-700" : "text-red-700"}`}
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
            className="inline-flex h-8 items-center rounded-lg border bg-white px-3 text-sm font-medium hover:bg-muted"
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

function TurnView({ turn, access }: { turn: Turn; access: Access }) {
  return (
    <li className="space-y-3">
      <p className="ml-auto w-fit max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground">
        {turn.question}
      </p>
      <div className="space-y-3">
        {turn.steps.length > 0 ? (
          <ul className="space-y-1">
            {turn.steps.map((step, i) => (
              <li key={i} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Check aria-hidden className="h-3.5 w-3.5 text-emerald-600" />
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
        {turn.proposals.map((proposal, i) => (
          <ProposalCard key={i} proposal={proposal} access={access} />
        ))}
        {turn.status === "stopped" ? (
          <p className="text-xs text-muted-foreground">Stopped.</p>
        ) : null}
        {turn.problem ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {turn.problem}
          </p>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The top-bar button and the panel. Rendered by the app shell only when the
 * server has the assistant switched on.
 */
export function AssistantPanel({ manager, confirm, available }: Access) {
  const access: Access = { manager, confirm, available };
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const turnsRef = useRef<Turn[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const nextId = useRef(1);

  turnsRef.current = turns;
  const busy = turns.some((t) => t.status === "streaming");

  useEffect(() => setMounted(true), []);

  const update = useCallback((id: number, change: (turn: Turn) => Turn) => {
    setTurns((all) => all.map((t) => (t.id === id ? change(t) : t)));
  }, []);

  const ask = useCallback(
    async (raw: string) => {
      const question = raw.trim().slice(0, MAX_QUESTION);
      if (!question || turnsRef.current.some((t) => t.status === "streaming")) return;
      const id = nextId.current++;
      const messages = conversationToSend(
        turnsRef.current
          .filter((t) => t.status === "done")
          .map((t) => ({ question: t.question, answer: t.answer })),
        question,
      );
      setTurns((all) => [
        ...all,
        { id, question, answer: "", steps: [], proposals: [], status: "streaming", problem: null },
      ]);
      setDraft("");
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
            } else if (event.t === "proposal" && typeof event.v === "object" && event.v !== null) {
              const proposal = event.v as SaleProposal;
              update(id, (t) => ({ ...t, proposals: [...t.proposals, proposal] }));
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
  }, [open]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns]);

  const panel = open ? (
    <div
      role="dialog"
      aria-label="Ask TAG IT"
      className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l bg-white shadow-2xl sm:w-[440px]"
    >
      <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
        <div>
          <p className="flex items-center gap-2 font-semibold">
            <Sparkles aria-hidden className="h-4 w-4 text-brand" /> Ask TAG IT
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Answers from your brand&apos;s own data. It can draft a change; a Manager confirms it.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close Ask TAG IT"
          onClick={() => setOpen(false)}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div ref={logRef} className="flex-1 overflow-y-auto px-5 py-4" aria-live="polite">
        {turns.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Try one of these:</p>
            <ul className="space-y-2">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => void ask(s)}
                    className="w-full rounded-xl border bg-white px-3 py-2 text-left text-sm hover:bg-muted"
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ul className="space-y-6">
            {turns.map((turn) => (
              <TurnView key={turn.id} turn={turn} access={access} />
            ))}
          </ul>
        )}
      </div>

      <form
        className="border-t p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(draft);
        }}
      >
        <div className="flex items-end gap-2 rounded-xl border bg-white p-2 focus-within:ring-2 focus-within:ring-brand/30">
          <label htmlFor="ask-tagit" className="sr-only">
            Your question
          </label>
          <textarea
            id="ask-tagit"
            ref={inputRef}
            rows={2}
            value={draft}
            maxLength={MAX_QUESTION}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void ask(draft);
              }
            }}
            placeholder="Ask about your products, items, sales or taps"
            className="max-h-40 min-h-[2.5rem] flex-1 resize-none bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          />
          {busy ? (
            <button
              type="button"
              aria-label="Stop"
              onClick={() => abortRef.current?.abort()}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border hover:bg-muted"
            >
              <Square aria-hidden className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Ask"
              disabled={!draft.trim()}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-foreground hover:bg-brand/90 disabled:opacity-40"
            >
              <ArrowUp aria-hidden className="h-4 w-4" />
            </button>
          )}
        </div>
        <p className="mt-2 px-1 text-[11px] text-muted-foreground">
          Powered by Claude. Answers can be wrong; nothing changes unless a Manager confirms.
        </p>
      </form>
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
        <kbd className="hidden rounded bg-white/20 px-1.5 text-[11px] font-medium lg:inline">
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
            className="flex w-full items-center gap-2 rounded-xl border bg-white px-3 py-2.5 text-left text-sm hover:bg-muted"
          >
            <Sparkles aria-hidden className="h-4 w-4 shrink-0 text-brand" />
            {s}
          </button>
        </li>
      ))}
    </ul>
  );
}
