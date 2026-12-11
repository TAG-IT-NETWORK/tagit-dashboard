/**
 * What the console's Ask TAG IT accepts from the browser, and how often
 * (ADMIN-AI-1). Pure functions, unit-tested; no network, no session. Shared
 * by the route and the panel. Modelled on the brand app's own limits.
 */

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

/** The most turns of one conversation sent back with each question. */
export const MAX_TURNS = 20;
/** One question. Room for a pasted product sheet or a brand's "about" text. */
export const MAX_QUESTION_CHARS = 6_000;
/** One earlier answer, as the browser kept it. */
export const MAX_ANSWER_CHARS = 8_000;
/** Everything together. */
export const MAX_TOTAL_CHARS = 40_000;
/** The request body, in bytes (UTF-8): the route refuses anything larger. */
export const MAX_BODY_BYTES = 64_000;

/**
 * The conversation from a request body, or null when it is not one we accept.
 *
 * Only plain text comes in: no tool calls, no tool results, no system text,
 * no drafts. Turns alternate, start and end with the person. Earlier answers
 * are the browser's copy and are trusted for nothing: every draft is made
 * again by the tools, and every form checks what it sends.
 */
export function parseConversation(body: unknown): ChatTurn[] | null {
  if (typeof body !== "object" || body === null) return null;
  const raw = (body as { messages?: unknown }).messages;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_TURNS) return null;

  const turns: ChatTurn[] = [];
  let total = 0;
  for (let i = 0; i < raw.length; i++) {
    const entry: unknown = raw[i];
    if (typeof entry !== "object" || entry === null) return null;
    const { role, text, ...rest } = entry as { role?: unknown; text?: unknown };
    if (Object.keys(rest).length > 0) return null;
    const expected = i % 2 === 0 ? "user" : "assistant";
    if (role !== expected || typeof text !== "string") return null;
    const trimmed = text.trim();
    const max = role === "user" ? MAX_QUESTION_CHARS : MAX_ANSWER_CHARS;
    if (trimmed.length === 0 || trimmed.length > max) return null;
    total += trimmed.length;
    if (total > MAX_TOTAL_CHARS) return null;
    turns.push({ role: expected, text: trimmed });
  }
  return turns[turns.length - 1]?.role === "user" ? turns : null;
}

/** One earlier question and the answer the browser kept for it. */
export interface AnsweredPair {
  question: string;
  answer: string;
}

const encoder = new TextEncoder();
const BODY_BUDGET = MAX_BODY_BYTES - 1_000;
const turnBytes = (turn: ChatTurn) => encoder.encode(JSON.stringify(turn)).length + 1;

/**
 * What the panel sends with a new question: the newest earlier pairs that
 * fit the limits above, oldest first, then the question. Older pairs are
 * dropped rather than the request refused, so a long chat keeps working.
 */
export function conversationToSend(pairs: AnsweredPair[], question: string): ChatTurn[] {
  const asked = question.trim().slice(0, MAX_QUESTION_CHARS);
  const last: ChatTurn = { role: "user", text: asked };
  let total = asked.length;
  let bytes = encoder.encode('{"messages":[]}').length + turnBytes(last);
  const kept: ChatTurn[] = [];
  const maxPairs = Math.floor((MAX_TURNS - 1) / 2);
  for (let i = pairs.length - 1; i >= 0 && kept.length / 2 < maxPairs; i--) {
    const q = pairs[i]!.question.trim().slice(0, MAX_QUESTION_CHARS).trim();
    const a = pairs[i]!.answer.trim().slice(0, MAX_ANSWER_CHARS).trim();
    if (!q || !a) continue;
    const pair: ChatTurn[] = [
      { role: "user", text: q },
      { role: "assistant", text: a },
    ];
    const pairBytes = turnBytes(pair[0]!) + turnBytes(pair[1]!);
    if (total + q.length + a.length > MAX_TOTAL_CHARS || bytes + pairBytes > BODY_BUDGET) break;
    total += q.length + a.length;
    bytes += pairBytes;
    kept.unshift(...pair);
  }
  return [...kept, last];
}

/**
 * True when the request was sent by a page of this app, not by another site:
 * the browser's Origin must name the host the request came to.
 */
export function fromThisApp(headers: Headers): boolean {
  const origin = headers.get("origin");
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (origin === null || host === null) return false;
  try {
    return new URL(origin).host === host.split(",")[0]!.trim();
  } catch {
    return false;
  }
}

export const ASK_WINDOW_MS = 10 * 60 * 1000;

/**
 * A sliding-window counter per key. It lives in the server's memory, so each
 * running copy of the app counts on its own: it slows one person down, it is
 * not a hard ceiling. The hard ceiling is the spend limit on the key.
 */
export class AskLimiter {
  private readonly seen = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs = ASK_WINDOW_MS,
  ) {}

  /** True and counted when `who` may ask now; false when over the limit. */
  take(who: string, now = Date.now()): boolean {
    const from = now - this.windowMs;
    const recent = (this.seen.get(who) ?? []).filter((at) => at > from);
    if (recent.length >= this.limit) {
      this.seen.set(who, recent);
      return false;
    }
    recent.push(now);
    this.seen.set(who, recent);
    if (this.seen.size > 5_000) {
      for (const [key, times] of this.seen) {
        if (times.every((at) => at <= from)) this.seen.delete(key);
      }
    }
    return true;
  }
}

/** Answers one person may have running at once. */
export class OneAtATime {
  private readonly running = new Set<string>();

  start(who: string): boolean {
    if (this.running.has(who)) return false;
    this.running.add(who);
    return true;
  }

  end(who: string): void {
    this.running.delete(who);
  }
}

/**
 * A request body as text, read only up to `maxBytes`: null when it is
 * longer, whether or not the request said its length.
 */
export async function readCapped(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<string | null> {
  if (body === null) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}
