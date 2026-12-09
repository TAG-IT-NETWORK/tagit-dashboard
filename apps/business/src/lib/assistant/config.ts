/**
 * Ask TAG IT's settings, read from the server's environment. SERVER ONLY.
 *
 * ANTHROPIC_API_KEY   turns the assistant on. Without it the button is hidden
 *                     and the route answers 503. Use a key made for this app,
 *                     with a monthly spend limit, not a copy of another one.
 * ASSISTANT_MODEL     one of MODELS; anything else falls back to the default.
 * ASSISTANT_EFFORT    one of EFFORTS; anything else falls back to the default.
 * ASSISTANT_CONFIRM   "on" lets a Manager confirm a drafted change from the chat.
 *                     Off by default: a draft then links to the Items page. Turn
 *                     it on only once the assistant's STRIDE is signed off
 *                     (SEC-RESET-002 section 9: an agent-started change).
 */

export const MODELS = ["claude-opus-5-5", "claude-sonnet-5-5"] as const;
export type AssistantModel = (typeof MODELS)[number];

type Env = Readonly<Record<string, string | undefined>>;

export const EFFORTS = ["low", "medium", "high"] as const;
export type AssistantEffort = (typeof EFFORTS)[number];

export function assistantEnabled(env: Env = process.env): boolean {
  return typeof env.ANTHROPIC_API_KEY === "string" && env.ANTHROPIC_API_KEY.trim().length > 0;
}

export function assistantModel(env: Env = process.env): AssistantModel {
  const asked = env.ASSISTANT_MODEL?.trim();
  return (MODELS as readonly string[]).includes(asked ?? "")
    ? (asked as AssistantModel)
    : "claude-opus-5-5";
}

export function assistantEffort(env: Env = process.env): AssistantEffort {
  const asked = env.ASSISTANT_EFFORT?.trim();
  return (EFFORTS as readonly string[]).includes(asked ?? "")
    ? (asked as AssistantEffort)
    : "medium";
}

export function assistantConfirmEnabled(env: Env = process.env): boolean {
  return env.ASSISTANT_CONFIRM?.trim() === "on";
}
