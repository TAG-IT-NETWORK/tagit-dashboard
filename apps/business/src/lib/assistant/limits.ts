/**
 * What Ask TAG IT accepts from the browser, and how often. Pure functions,
 * unit-tested; no network, no session.
 */

/** A file the person attached to a question: plain text (CSV, TSV or TXT). */
export interface ChatFile {
  name: string;
  text: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  /** Only on a question, and on one question of the conversation at most. */
  file?: ChatFile;
}

/** The most turns of one conversation sent back with each question. */
export const MAX_TURNS = 20;
/** One question. */
export const MAX_QUESTION_CHARS = 2_000;
/** One earlier answer, as the browser kept it. */
export const MAX_ANSWER_CHARS = 8_000;
/** Everything together. */
export const MAX_TOTAL_CHARS = 40_000;
/** The conversation's part of the request body, in bytes (UTF-8). */
export const MAX_CONVERSATION_BYTES = 64_000;
/** An attached file's text, in bytes (UTF-8). About 500 rows of a CSV. */
export const MAX_FILE_BYTES = 40_000;
export const MAX_FILE_LINES = 1_000;
export const MAX_FILE_NAME_CHARS = 100;
export const FILE_EXTENSIONS = [".csv", ".tsv", ".txt"] as const;
/**
 * The request body, in bytes (UTF-8): the route refuses anything larger.
 * The conversation, plus the file as JSON (escaping at most doubles it,
 * since parseFile refuses the control characters that escape longer).
 */
export const MAX_BODY_BYTES = MAX_CONVERSATION_BYTES + 2 * MAX_FILE_BYTES + 2_000;

const encoder = new TextEncoder();
/** Control characters other than tab, line feed and carriage return. */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/**
 * A file's text as it is sent: without a byte-order mark, with plain line
 * breaks. Null when it is not a text file we accept: empty, too large, too
 * many lines, or holding control characters.
 */
export function cleanFileText(raw: string): string | null {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (text.trim().length === 0 || CONTROL.test(text)) return null;
  if (encoder.encode(text).length > MAX_FILE_BYTES) return null;
  if (text.split("\n").length > MAX_FILE_LINES) return null;
  return text;
}

/** Whether a file name is one we accept: short, one line, .csv / .tsv / .txt. */
export function fileNameAccepted(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    name.trim().length > 0 &&
    name.length <= MAX_FILE_NAME_CHARS &&
    !CONTROL.test(name) &&
    !/[\r\n]/.test(name) &&
    FILE_EXTENSIONS.some((ext) => lower.endsWith(ext))
  );
}

/** An attached file from a request, or null when it is not one we accept. */
export function parseFile(raw: unknown): ChatFile | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { name, text } = raw as { name?: unknown; text?: unknown };
  if (typeof name !== "string" || typeof text !== "string") return null;
  const trimmed = name.trim();
  if (!fileNameAccepted(trimmed)) return null;
  const clean = cleanFileText(text);
  return clean === null ? null : { name: trimmed, text: clean };
}

/**
 * The conversation from a request body, or null when it is not one we accept.
 *
 * Only plain text comes in: no tool calls, no tool results, no system text.
 * Turns alternate, start and end with the person. One question may carry a
 * text file the person attached (parseFile); it is data, like the rest. Earlier answers are the
 * browser's copy and are not trusted for anything: the tools always work on
 * the session's brand, and every change is checked again when confirmed.
 */
export function parseConversation(body: unknown): ChatTurn[] | null {
  if (typeof body !== "object" || body === null) return null;
  const raw = (body as { messages?: unknown }).messages;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_TURNS) return null;

  const turns: ChatTurn[] = [];
  let total = 0;
  let files = 0;
  for (let i = 0; i < raw.length; i++) {
    const entry: unknown = raw[i];
    if (typeof entry !== "object" || entry === null) return null;
    const { role, text, file } = entry as { role?: unknown; text?: unknown; file?: unknown };
    const expected = i % 2 === 0 ? "user" : "assistant";
    if (role !== expected || typeof text !== "string") return null;
    const trimmed = text.trim();
    const max = role === "user" ? MAX_QUESTION_CHARS : MAX_ANSWER_CHARS;
    if (trimmed.length === 0 || trimmed.length > max) return null;
    total += trimmed.length;
    if (total > MAX_TOTAL_CHARS) return null;
    if (file === undefined) {
      turns.push({ role: expected, text: trimmed });
      continue;
    }
    // One file in the whole conversation, and only on a question.
    if (expected !== "user" || files > 0) return null;
    const parsed = parseFile(file);
    if (parsed === null) return null;
    files += 1;
    turns.push({ role: expected, text: trimmed, file: parsed });
  }
  return turns[turns.length - 1]?.role === "user" ? turns : null;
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

/** Questions per person in one window. */
export const ASK_LIMIT = 20;
export const ASK_WINDOW_MS = 10 * 60 * 1000;

/**
 * A sliding-window counter per person. It lives in the server's memory, so
 * each running copy of the app counts on its own: it slows one person down,
 * it is not a hard ceiling. The hard ceiling is the spend limit on the key.
 */
export class AskLimiter {
  private readonly seen = new Map<string, number[]>();

  constructor(
    private readonly limit = ASK_LIMIT,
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
    if (this.seen.size > 5_000) this.sweep(from);
    return true;
  }

  private sweep(from: number): void {
    for (const [who, times] of this.seen) {
      if (times.every((at) => at <= from)) this.seen.delete(who);
    }
  }
}

/** Answers one person may have running at once. */
export class OneAtATime {
  private readonly running = new Set<string>();

  /** True and marked running when `who` has no answer running now. */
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
