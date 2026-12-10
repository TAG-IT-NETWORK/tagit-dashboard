import Anthropic from "@anthropic-ai/sdk";

import {
  assistantConfirmEnabled,
  assistantEffort,
  assistantEnabled,
  assistantModel,
  confirmAllowed,
  confirmPreferredFrom,
} from "@/lib/assistant/config";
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
  type StreamFn,
} from "@/lib/assistant/run";
import { loadBrand } from "@/lib/brand-request";

/**
 * Ask TAG IT: one question in, one streamed answer out (NDJSON, one event per
 * line, see AssistantEvent).
 *
 * Who: a signed-in brand session only. The middleware lets brand sessions
 * through (BRAND_API_PREFIXES in lib/access.ts); this route reads the session
 * again and works only on that brand. The request must come from this app's
 * own pages (same origin).
 *
 * What is logged: counts and timing only. Never a question, an answer, a
 * name or an email.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** 20 questions per person and 60 per brand in ten minutes; one answer at a time per person. */
const perPerson = new AskLimiter(20);
const perBrand = new AskLimiter(60);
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

  const brand = await loadBrand();
  if (brand === null) return refuse(401, "UNAUTHENTICATED");
  const { session, profile } = brand;

  const length = Number(req.headers.get("content-length") ?? "0");
  if (!Number.isFinite(length) || length > MAX_BODY_BYTES) return refuse(413, "TOO_LARGE");
  // Read only up to the cap, also when the request does not say its length.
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
  // Logged as a size only: never the file's name or content.
  const attached = turns.find((turn) => turn.file)?.file;
  const fileBytes = attached ? new TextEncoder().encode(attached.text).length : 0;

  const who = `${session.brandId}:${session.email}`;
  if (!perPerson.take(who) || !perBrand.take(session.brandId)) {
    return refuse(429, "TOO_MANY_QUESTIONS");
  }
  if (!running.start(who)) return refuse(429, "ONE_AT_A_TIME");

  const encoder = new TextEncoder();
  const started = Date.now();
  const sdk = anthropic();
  const stream: StreamFn = (params, options) => sdk.beta.messages.stream(params, options);

  const body$ = new ReadableStream<Uint8Array>({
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
      let stats = null;
      try {
        stats = await runAssistant({
          stream,
          session,
          brandName: profile.name,
          turns,
          emit,
          model: assistantModel(),
          effort: assistantEffort(),
          confirm: confirmAllowed({
            available: assistantConfirmEnabled(),
            role: session.role,
            preferred: confirmPreferredFrom(req.headers.get("cookie")),
          }),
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
            msg: "assistant",
            brand: session.brandId,
            outcome,
            ms: Date.now() - started,
            turns: turns.length,
            fileBytes,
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

  return new Response(body$, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
