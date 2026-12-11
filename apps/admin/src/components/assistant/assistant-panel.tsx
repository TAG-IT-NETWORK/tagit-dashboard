"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@tagit/ui";
import { Loader2, Send, Sparkles, Square, X } from "lucide-react";

import {
  type BrandDraft,
  type Draft,
  FIELD_WORDS,
  PRODUCT_FIELDS,
  type ProductDraft,
  readDraft,
} from "@/lib/assistant/draft";
import { offerDraft } from "@/lib/assistant/fill";
import { conversationToSend, MAX_QUESTION_CHARS } from "@/lib/assistant/limits";

/**
 * Ask TAG IT in the staff console (ADMIN-AI-1): a chat that drafts a brand or
 * a product from what staff paste or describe.
 *
 * The chat writes nothing. A draft is a card; "Fill the form" puts its values
 * into the console's own form (Add a brand, or New product and then the
 * product's Details tab) and sends nothing. Staff check the form and press
 * its own button, which sends what it sends today.
 *
 * The panel stays mounted while closed, so the conversation survives moving
 * between pages. It is kept in this tab only.
 */

interface Turn {
  id: number;
  question: string;
  answer: string;
  steps: string[];
  drafts: Draft[];
  status: "streaming" | "done" | "error" | "stopped";
  problem: string | null;
}

const STATUS_WORDS: Record<number, string> = {
  401: "Your sign-in has ended. Sign in again, then ask.",
  403: "Ask TAG IT is for TAG IT staff only.",
  413: "That was too long to send. Try a shorter paste.",
  429: "Too many questions at once. Wait a minute, then ask again.",
  503: "Ask TAG IT is not switched on yet.",
};

const EXAMPLES = [
  "Draft a brand: Aurora Skin, a Korean skincare brand.",
  "Draft a product from this sheet:\n",
  "What can you draft for me?",
];

export function AssistantPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const turnsRef = useRef<Turn[]>([]);
  turnsRef.current = turns;
  const nextId = useRef(1);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const busy = turns.some((t) => t.status === "streaming");
  const update = (id: number, change: (t: Turn) => Turn) =>
    setTurns((all) => all.map((t) => (t.id === id ? change(t) : t)));

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [turns]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const ask = useCallback(async (raw: string) => {
    const typed = raw.trim().slice(0, MAX_QUESTION_CHARS);
    if (!typed || turnsRef.current.some((t) => t.status === "streaming")) return;
    const id = nextId.current++;
    const messages = conversationToSend(
      turnsRef.current
        .filter((t) => t.status === "done")
        .map((t) => ({ question: t.question, answer: t.answer })),
      typed,
    );
    setTurns((all) => [
      ...all,
      {
        id,
        question: typed,
        answer: "",
        steps: [],
        drafts: [],
        status: "streaming",
        problem: null,
      },
    ]);
    setQuestion("");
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
        const problem =
          STATUS_WORDS[res.status] ??
          "Ask TAG IT could not answer just now. Try again in a moment.";
        update(id, (t) => ({ ...t, status: "error", problem }));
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
            const piece = event.v;
            update(id, (t) => ({ ...t, answer: t.answer + piece }));
          } else if (event.t === "step" && typeof event.v === "string") {
            const step = event.v;
            update(id, (t) => ({ ...t, steps: [...t.steps, step] }));
          } else if (event.t === "draft") {
            const draft = readDraft(event.v);
            if (draft !== null) update(id, (t) => ({ ...t, drafts: [...t.drafts, draft] }));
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
      abortRef.current = null;
    }
  }, []);

  return (
    <aside
      role="dialog"
      aria-label="Ask TAG IT"
      aria-hidden={!open}
      inert={!open}
      data-assistant-panel
      className={`fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-border bg-background shadow-xl transition-transform duration-200 sm:w-[440px] ${open ? "translate-x-0" : "translate-x-full"}`}
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Sparkles className="h-4 w-4 text-brand" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">Ask TAG IT</p>
          <p className="text-xs text-muted-foreground">
            Drafts a brand or a product for you to check. It never creates anything.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Ask TAG IT"
          className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {turns.length === 0 && (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Paste a brand&apos;s own words or a product sheet, and say what to draft. You fill the
              console&apos;s form from the draft and press its button yourself.
            </p>
            <div className="flex flex-col gap-2">
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => {
                    setQuestion(example);
                    inputRef.current?.focus();
                  }}
                  className="rounded-lg border border-border px-3 py-2 text-left hover:bg-muted"
                >
                  {example.trim()}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn) => (
          <div key={turn.id} className="space-y-2" data-assistant-turn>
            <p className="ml-8 whitespace-pre-wrap rounded-lg bg-muted px-3 py-2 text-sm">
              {turn.question.length > 600 ? `${turn.question.slice(0, 600)}…` : turn.question}
            </p>
            {turn.steps.length > 0 && (
              <ul className="space-y-0.5 text-xs text-muted-foreground">
                {turn.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            )}
            {turn.answer && <p className="whitespace-pre-wrap text-sm">{turn.answer}</p>}
            {turn.status === "streaming" && !turn.answer && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Thinking…
              </p>
            )}
            {turn.drafts.map((draft, i) => (
              <DraftCard key={i} draft={draft} onFilled={onClose} />
            ))}
            {turn.status === "error" && turn.problem && (
              <p role="alert" className="text-sm text-destructive">
                {turn.problem}
              </p>
            )}
            {turn.status === "stopped" && <p className="text-xs text-muted-foreground">Stopped.</p>}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form
        className="space-y-2 border-t border-border px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <textarea
          ref={inputRef}
          aria-label="Your question"
          value={question}
          maxLength={MAX_QUESTION_CHARS}
          rows={3}
          placeholder="Paste or describe a brand or a product…"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void ask(question);
            }
          }}
          className="flex w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground"
        />
        <div className="flex items-center gap-2">
          <p className="flex-1 text-xs text-muted-foreground">
            Please don&apos;t paste personal details: names, emails or phone numbers.
          </p>
          {busy ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => abortRef.current?.abort()}
            >
              <Square className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Stop
            </Button>
          ) : (
            <Button type="submit" size="sm" disabled={question.trim().length === 0}>
              <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Ask
            </Button>
          )}
        </div>
      </form>
    </aside>
  );
}

/** Which brand the console is creating for right now, read fresh; undefined when it could not be read. */
async function actingBrandNow(): Promise<string | null | undefined> {
  try {
    const res = await fetch("/api/brand-proxy/acting", { cache: "no-store" });
    const body = (await res.json().catch(() => null)) as { ok?: unknown; acting?: unknown } | null;
    if (!res.ok || body?.ok !== true) return undefined;
    return typeof body.acting === "string" ? body.acting : null;
  } catch {
    return undefined;
  }
}

/**
 * One draft, and the only thing it can do: fill a form on screen. A product
 * fills only while the console is creating for the brand the draft was made
 * for, checked again at the moment of filling (staff may have switched).
 */
export function DraftCard({ draft, onFilled }: { draft: Draft; onFilled?: () => void }) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const fillBrand = (brand: BrandDraft) => {
    offerDraft("brand", brand);
    if (pathname !== "/brands") router.push("/brands");
    onFilled?.();
  };

  const fillProduct = async (product: ProductDraft) => {
    setChecking(true);
    setProblem(null);
    const acting = await actingBrandNow();
    setChecking(false);
    if (acting === undefined) {
      setProblem("Could not check which brand you are creating for. Try again.");
      return;
    }
    if (acting !== product.forBrand) {
      setProblem(
        `This draft is for ${product.forBrand}, but you are ${acting === null ? "not creating for any brand" : `creating for ${acting}`} now. On Brands, press Create for this brand on ${product.forBrand}'s card, then fill again.`,
      );
      return;
    }
    offerDraft("product-name", product);
    if (pathname !== "/catalog") router.push("/catalog");
    onFilled?.();
  };

  return (
    <div
      className="space-y-3 rounded-lg border border-border bg-card p-3 text-sm"
      data-draft={draft.kind}
    >
      {draft.kind === "brand" ? (
        <>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Brand draft
          </p>
          <div>
            <p className="text-xs text-muted-foreground">Name</p>
            <p className="font-medium">{draft.name}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Brand ID</p>
            <p className="break-all font-mono text-lg font-semibold" data-draft-brand-id>
              {draft.id}
            </p>
            <p className="text-xs text-warning">
              This can never be changed once the brand is added.
            </p>
          </div>
          <Button size="sm" onClick={() => fillBrand(draft)}>
            Fill the Add a brand form
          </Button>
        </>
      ) : (
        <>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Product draft for <span className="font-mono normal-case">{draft.forBrand}</span>
          </p>
          <div>
            <p className="text-xs text-muted-foreground">Name</p>
            <p className="font-medium">{draft.name}</p>
          </div>
          {PRODUCT_FIELDS.filter((field) => draft.details[field]).length > 0 && (
            <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1">
              {PRODUCT_FIELDS.filter((field) => draft.details[field]).map((field) => (
                <div key={field} className="contents">
                  <dt className="text-xs text-muted-foreground">{FIELD_WORDS[field]}</dt>
                  <dd className="whitespace-pre-wrap break-words text-xs">
                    {draft.details[field]}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <p className="text-xs text-muted-foreground">
            Then press Create draft, check the details and press Save.
          </p>
          <Button size="sm" onClick={() => void fillProduct(draft)} disabled={checking}>
            {checking && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            Fill the New product form
          </Button>
        </>
      )}
      {problem && (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
