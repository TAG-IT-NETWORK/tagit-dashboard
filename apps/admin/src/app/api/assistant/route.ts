import Anthropic from "@anthropic-ai/sdk";

import {
  AskLimiter,
  fromThisApp,
  MAX_BODY_BYTES,
  OneAtATime,
  parseConversation,
  readCapped,
} from "@/lib/assistant/limits";
import {
  failureWords,
  runAssistant,
  type AssistantEvent,
  type RunStats,
  type StreamFn,
} from "@/lib/assistant/run";
import {
  assistantEffort,
  assistantEnabled,
  assistantModel,
  loadStaff,
  serverReads,
} from "@/lib/assistant/server";

/**
 * POST /api/assistant: the staff console's Ask TAG IT (ADMIN-AI-1). One
 * question in, one streamed answer out (NDJSON, one AssistantEvent per line).
 *
 * Who: signed-in TAG IT staff only. The middleware gates the path; this route
 * reads the session again itself (lib/assistant/server.ts loadStaff) and
 * refuses signed-out visitors (401), brand accounts and people with no role
 * (403). The request must come from this app's own pages (same origin).
 *
 * What it can do: draft a brand or a product as a card. It writes nothing;
 * staff fill the console's own form from a card and press its button.
 *
 * What is logged: counts and timing only. Never a question, an answer, a
 * name, an email or a brand.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** 20 questions per person and 60 in all in ten minutes; one answer at a time per person. */
const perPerson = new AskLimiter(20);
const overall = new AskLimiter(60);
const running = new OneAtATime();

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  // Reads ANTHROPIC_API_KEY from the environment.
  client ??= new Anthropic({ maxRetries: 1 });
  return client;
}

function refuse(status: number, error: string): Response {
  return Response.json({ ok: false, error }, { status, headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request): Promise<Response> {
  if (!assistantEnabled()) return refuse(503, "ASSISTANT_NOT_CONFIGURED");
  if (!fromThisApp(req.headers)) return refuse(403, "FORBIDDEN");

  const who$ = await loadStaff();
  if (!who$.ok) return refuse(who$.status, who$.error);
  const { staff } = who$;

  const length = Number(req.headers.get("content-length") ?? "0");
  if (!Number.isFinite(length) || length > MAX_BODY_BYTES) return refuse(413, "TOO_LARGE");
  const text = await readCapped(req.body, MAX_BODY_BYTES).catch(() => null);
  if (text === null) return refuse(413, "TOO_LARGE");
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    return refuse(400, "BAD_REQUEST");
  }
  const turns = parseConversation(body);
  if (turns === null) return refuse(400, "BAD_REQUEST");

  const who = staff.email;
  if (!perPerson.take(who) || !overall.take("all")) return refuse(429, "TOO_MANY_QUESTIONS");
  if (!running.start(who)) return refuse(429, "ONE_AT_A_TIME");

  const encoder = new TextEncoder();
  const started = Date.now();
  const sdk = anthropic();
  const stream: StreamFn = (params, options) => sdk.beta.messages.stream(params, options);

  const answer = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (event: AssistantEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false;
        }
      };
      let outcome = "ok";
      let stats: RunStats | null = null;
      try {
        stats = await runAssistant({
          stream,
          staff,
          reads: serverReads,
          turns,
          emit,
          model: assistantModel(),
          effort: assistantEffort(),
          signal: req.signal,
        });
        emit({ t: "done" });
      } catch (err) {
        const failure = failureWords(err);
        outcome = failure.log;
        emit({ t: "error", v: failure.words });
      } finally {
        running.end(who);
        console.info(
          JSON.stringify({
            msg: "admin-assistant",
            role: staff.role,
            acting: staff.actingBrand !== null,
            outcome,
            ms: Date.now() - started,
            turns: turns.length,
            ...(stats ?? {}),
          }),
        );
        if (open) {
          open = false;
          try {
            controller.close();
          } catch {
            // The browser already went away.
          }
        }
      }
    },
  });

  return new Response(answer, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
