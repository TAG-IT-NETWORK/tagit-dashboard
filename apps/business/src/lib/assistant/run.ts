import Anthropic from "@anthropic-ai/sdk";

import type { BrandSession } from "@/lib/brand-session";

import type { AssistantEffort, AssistantModel } from "./config";
import type { ChatTurn } from "./limits";
import { ASSISTANT_RULES, sessionContext } from "./prompt";
import type { SaleProposal } from "./proposal";
import { ASSISTANT_TOOLS, runTool, TOOL_NAMES, type ToolOutcome } from "./tools";

/**
 * One answer from Ask TAG IT: the Messages API in a loop with the tools in
 * ./tools.ts. SERVER ONLY.
 *
 * A manual loop rather than the SDK's tool runner, because the browser is
 * sent more than text: one line per tool ("Checked your sales") and a card
 * for every drafted change. The loop is bounded three ways: MAX_ROUNDS
 * requests, MAX_TOKENS per request, and TIME_BUDGET_MS; at the last round
 * tools are switched off so the model answers with what it has.
 *
 * The history sent to the API only grows within one answer: each reply is
 * appended exactly as received, thinking included, so its reasoning stays
 * valid for the next round. Earlier answers come from the browser as plain
 * text, with no thinking at all, which the API accepts.
 */

export type AssistantEvent =
  | { t: "text"; v: string }
  | { t: "step"; v: string }
  | { t: "proposal"; v: SaleProposal }
  | { t: "done" }
  | { t: "error"; v: string };

export const MAX_ROUNDS = 6;
export const MAX_TOKENS = 16_000;
export const TIME_BUDGET_MS = 45_000;
/** At most this many drafted changes are shown for one answer. */
export const MAX_PROPOSALS = 10;

type StreamParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];
type Message = Anthropic.Beta.Messages.BetaMessage;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type ToolUse = Anthropic.Beta.Messages.BetaToolUseBlock;
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam;

/** The part of the SDK the loop uses; tests pass a fake. */
export interface StreamLike {
  on(event: "text", listener: (delta: string) => void): unknown;
  finalMessage(): Promise<Message>;
}
export type StreamFn = (params: StreamParams, options: { signal?: AbortSignal }) => StreamLike;

export interface RunStats {
  rounds: number;
  toolCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  stop: string;
}

export interface RunOptions {
  stream: StreamFn;
  session: BrandSession;
  brandName: string;
  turns: ChatTurn[];
  emit: (event: AssistantEvent) => void;
  model: AssistantModel;
  effort: AssistantEffort;
  signal?: AbortSignal;
  now?: Date;
  /** For tests: the clock the time budget is measured on. */
  clock?: () => number;
}

const REFUSED =
  "I can't help with that one. I can answer questions about your products, items, sales, taps and team.";
const CUT_SHORT = "\n\n(The answer was cut short. Try asking for less at once.)";

export async function runAssistant(options: RunOptions): Promise<RunStats> {
  const { stream, session, brandName, turns, emit, model, effort, signal } = options;
  const now = options.now ?? new Date();
  const clock = options.clock ?? Date.now;
  const started = clock();

  const system: Anthropic.Beta.Messages.BetaTextBlockParam[] = [
    // The same for every brand: cached across conversations.
    { type: "text", text: ASSISTANT_RULES, cache_control: { type: "ephemeral" } },
    { type: "text", text: sessionContext(brandName, session.role, now) },
  ];
  const messages: MessageParam[] = turns.map((turn) => ({ role: turn.role, content: turn.text }));

  const stats: RunStats = {
    rounds: 0,
    toolCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    stop: "none",
  };
  let proposals = 0;
  let retried = false;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const last = round === MAX_ROUNDS - 1 || clock() - started > TIME_BUDGET_MS;
    let wroteText = false;
    const call = stream(
      {
        model,
        max_tokens: MAX_TOKENS,
        system,
        tools: ASSISTANT_TOOLS,
        // Appended to only after this request has finished.
        messages,
        thinking: { type: "adaptive" },
        output_config: { effort },
        // Cache the conversation so far for the next round.
        cache_control: { type: "ephemeral" },
        // If the model declines on safety grounds, the API retries the same
        // request on a fallback model it picks.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        ...(last ? { tool_choice: { type: "none" as const } } : {}),
      },
      { signal },
    );
    call.on("text", (delta) => {
      wroteText = true;
      emit({ t: "text", v: delta });
    });

    let message: Message;
    try {
      message = await call.finalMessage();
    } catch (err) {
      if (err instanceof Anthropic.APIUserAbortError) {
        stats.stop = "aborted";
        return stats;
      }
      // An API error is the caller's to put in words. Anything else (a tool
      // input that could not be read, a dropped connection) is retried once,
      // if nothing was shown yet for this round.
      if (err instanceof Anthropic.APIError || retried || wroteText) throw err;
      retried = true;
      round -= 1;
      continue;
    }

    stats.rounds += 1;
    stats.inputTokens += message.usage.input_tokens;
    stats.outputTokens += message.usage.output_tokens;
    stats.cacheReadTokens += message.usage.cache_read_input_tokens ?? 0;
    stats.cacheWriteTokens += message.usage.cache_creation_input_tokens ?? 0;
    stats.stop = message.stop_reason ?? "none";

    if (message.stop_reason === "refusal") {
      emit({ t: "text", v: wroteText ? `\n\n${REFUSED}` : REFUSED });
      return stats;
    }
    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      continue;
    }

    const uses = message.content.filter((block): block is ToolUse => block.type === "tool_use");
    if (uses.length === 0) {
      if (message.stop_reason === "max_tokens") emit({ t: "text", v: CUT_SHORT });
      return stats;
    }
    // A tool call cut off by the token limit may look complete; never run it.
    if (message.stop_reason === "max_tokens") {
      emit({ t: "text", v: CUT_SHORT });
      return stats;
    }

    messages.push({ role: "assistant", content: message.content });
    const outcomes: ToolOutcome[] = await Promise.all(
      uses.map((use) =>
        TOOL_NAMES.has(use.name)
          ? runTool(session, use.name, use.input, now)
          : Promise.resolve<ToolOutcome>({
              content: JSON.stringify({ error: "There is no such tool." }),
              isError: true,
              step: "Tried an unknown tool",
              proposal: null,
            }),
      ),
    );
    stats.toolCalls += uses.length;

    const results: ToolResult[] = uses.map((use, i) => {
      const outcome = outcomes[i]!;
      emit({ t: "step", v: outcome.step });
      if (outcome.proposal !== null && proposals < MAX_PROPOSALS) {
        proposals += 1;
        emit({ t: "proposal", v: outcome.proposal });
      }
      return {
        type: "tool_result",
        tool_use_id: use.id,
        content: outcome.content,
        ...(outcome.isError ? { is_error: true } : {}),
      };
    });
    messages.push({ role: "user", content: results });
  }

  // Only reached if the last round still asked for tools.
  emit({
    t: "text",
    v: "\n\nThat needed more lookups than one answer allows. Try a narrower question.",
  });
  stats.stop = "round-limit";
  return stats;
}

/** Plain words for an API failure; never the API's own message. */
export function failureWords(err: unknown): { words: string; log: string } {
  if (err instanceof Anthropic.RateLimitError) {
    return { words: "Ask TAG IT is busy right now. Try again in a minute.", log: "rate-limited" };
  }
  if (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError
  ) {
    return {
      words: "Ask TAG IT is not set up correctly. Tell your TAG IT contact.",
      log: "key-refused",
    };
  }
  if (err instanceof Anthropic.BadRequestError) {
    return {
      words: "That question could not be answered. Try asking it another way.",
      log: "bad-request",
    };
  }
  if (err instanceof Anthropic.APIError) {
    return {
      words: "Ask TAG IT could not answer just now. Try again in a moment.",
      log: `api-${err.status ?? "error"}`,
    };
  }
  return {
    words: "Ask TAG IT could not answer just now. Try again in a moment.",
    log: "failed",
  };
}
