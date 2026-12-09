import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The answer loop, against a fake Messages API: no network, no key.
 */

const tools = vi.hoisted(() => ({ runTool: vi.fn() }));
vi.mock("@/lib/assistant/tools", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/assistant/tools")>()),
  runTool: tools.runTool,
}));

const { failureWords, MAX_ROUNDS, runAssistant } = await import("@/lib/assistant/run");
type Event = Parameters<Parameters<typeof runAssistant>[0]["emit"]>[0];

const session = { email: "boss@visora.test", role: "admin", brandId: "visora" } as never;

interface Reply {
  text?: string;
  tools?: Array<{ id: string; name: string; input: unknown }>;
  stop?: string;
  throws?: unknown;
}

function message(reply: Reply) {
  const content: unknown[] = [{ type: "thinking", thinking: "", signature: "sig" }];
  if (reply.text) content.push({ type: "text", text: reply.text });
  for (const t of reply.tools ?? []) content.push({ type: "tool_use", ...t });
  return {
    content,
    stop_reason: reply.stop ?? (reply.tools?.length ? "tool_use" : "end_turn"),
    usage: {
      input_tokens: 100,
      output_tokens: 10,
      cache_read_input_tokens: 50,
      cache_creation_input_tokens: 0,
    },
  };
}

/** A fake stream function that answers with `replies` in order, and records each request. */
function fakeApi(replies: Reply[]) {
  const requests: Array<Record<string, any>> = [];
  const stream = vi.fn((params: Record<string, any>) => {
    // A deep copy: what was sent, not what the loop did to it afterwards.
    requests.push(structuredClone(params));
    const reply = replies[Math.min(requests.length - 1, replies.length - 1)]!;
    let onText: ((d: string) => void) | null = null;
    return {
      on(_event: "text", listener: (delta: string) => void) {
        onText = listener;
        return this;
      },
      async finalMessage() {
        if (reply.throws) throw reply.throws;
        if (reply.text) onText?.(reply.text);
        return message(reply);
      },
    };
  });
  return { stream: stream as never, requests };
}

async function run(replies: Reply[], extra: Record<string, unknown> = {}) {
  const api = fakeApi(replies);
  const events: Event[] = [];
  const stats = await runAssistant({
    stream: api.stream,
    session,
    brandName: "Visora",
    turns: [{ role: "user", text: "How many taps this week?" }],
    emit: (e) => events.push(e),
    model: "claude-opus-5-5",
    effort: "medium",
    now: new Date("2026-12-09T12:00:00Z"),
    ...extra,
  });
  return { ...api, events, stats };
}

beforeEach(() => {
  vi.clearAllMocks();
  tools.runTool.mockResolvedValue({
    content: '{"last7Days":12}',
    isError: false,
    step: "Read your taps",
    proposal: null,
  });
});

describe("one answer", () => {
  it("runs a tool, sends its result back, then streams the answer", async () => {
    const { requests, events, stats } = await run([
      { tools: [{ id: "tu_1", name: "get_taps", input: {} }] },
      { text: "12 taps this week." },
    ]);
    expect(tools.runTool).toHaveBeenCalledWith(session, "get_taps", {}, expect.any(Date));
    expect(events).toEqual([
      { t: "step", v: "Read your taps" },
      { t: "text", v: "12 taps this week." },
    ]);
    expect(stats).toMatchObject({
      rounds: 2,
      toolCalls: 1,
      inputTokens: 200,
      cacheReadTokens: 100,
      stop: "end_turn",
    });

    // The second request is the first plus the reply, unchanged (thinking
    // included), plus the tool result: the history only grows.
    const [first, second] = requests as [Record<string, any>, Record<string, any>];
    expect(second.messages.slice(0, first.messages.length)).toEqual(first.messages);
    expect(second.messages[1]).toEqual({
      role: "assistant",
      content: message({ tools: [{ id: "tu_1", name: "get_taps", input: {} }] }).content,
    });
    expect(second.messages[2]).toEqual({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "tu_1", content: '{"last7Days":12}' }],
    });
    expect(second.system).toEqual(first.system);
    expect(second.tools).toEqual(first.tools);
  });

  it("asks for the model, effort, thinking, caching and fallback it should", async () => {
    const { requests } = await run([{ text: "Hi." }]);
    const req = requests[0]!;
    expect(req).toMatchObject({
      model: "claude-opus-5-5",
      max_tokens: 16_000,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      cache_control: { type: "ephemeral" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    expect(req.tool_choice).toBeUndefined();
    expect(req.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(req.system[1].text).toContain('"Visora"');
    expect(req.system[1].text).toContain("Wednesday, 9 December 2026");
    expect(req.messages).toEqual([{ role: "user", content: "How many taps this week?" }]);
  });

  it("marks a failed tool result as an error, and sends a drafted change to the browser", async () => {
    const draft = {
      intent: "reprice",
      item: "69",
      productId: "tpl_1",
      productName: "Visora One",
      price: "449.00",
      currentPrice: "$499.00",
    };
    tools.runTool
      .mockResolvedValueOnce({
        content: '{"error":"x"}',
        isError: true,
        step: "Looked up item 70",
        proposal: null,
      })
      .mockResolvedValueOnce({
        content: '{"drafted":true}',
        isError: false,
        step: "Drafted a change to item 69",
        proposal: draft,
      });
    const { requests, events } = await run([
      {
        tools: [
          { id: "a", name: "find_item", input: { item: "70" } },
          { id: "b", name: "propose_price_change", input: { item: "69", price: "449" } },
        ],
      },
      { text: "Drafted." },
    ]);
    expect(requests[1]!.messages[2].content).toEqual([
      { type: "tool_result", tool_use_id: "a", content: '{"error":"x"}', is_error: true },
      { type: "tool_result", tool_use_id: "b", content: '{"drafted":true}' },
    ]);
    expect(events).toContainEqual({ t: "proposal", v: draft });
  });
});

describe("the limits", () => {
  it("switches tools off on the last round, and says so if the model still asks", async () => {
    const { requests, events, stats } = await run([
      { tools: [{ id: "x", name: "get_taps", input: {} }] },
    ]);
    expect(requests).toHaveLength(MAX_ROUNDS);
    expect(requests.slice(0, -1).every((r) => r.tool_choice === undefined)).toBe(true);
    expect(requests.at(-1)!.tool_choice).toEqual({ type: "none" });
    expect(stats.stop).toBe("round-limit");
    expect(events.at(-1)).toMatchObject({
      t: "text",
      v: expect.stringContaining("narrower question"),
    });
  });

  it("switches tools off early once the time budget is spent", async () => {
    let now = 0;
    const clock = () => (now += 30_000);
    const { requests } = await run(
      [
        { tools: [{ id: "x", name: "get_taps", input: {} }] },
        { tools: [{ id: "y", name: "get_taps", input: {} }] },
        { text: "Done." },
      ],
      { clock },
    );
    expect(requests[0]!.tool_choice).toBeUndefined();
    expect(requests[1]!.tool_choice).toEqual({ type: "none" });
  });

  it("runs no tool from a reply that was refused or cut short", async () => {
    const refused = await run([
      { text: "Partial", tools: [{ id: "x", name: "get_taps", input: {} }], stop: "refusal" },
    ]);
    expect(refused.events.at(-1)).toMatchObject({
      t: "text",
      v: expect.stringContaining("can't help"),
    });
    const cut = await run([
      {
        tools: [{ id: "x", name: "propose_take_off_sale", input: { item: "69" } }],
        stop: "max_tokens",
      },
    ]);
    expect(cut.events.at(-1)).toMatchObject({ t: "text", v: expect.stringContaining("cut short") });
    expect(tools.runTool).not.toHaveBeenCalled();
  });
});

describe("failures", () => {
  it("passes an API error up, and retries anything else once", async () => {
    const limited = new Anthropic.RateLimitError(429, {}, "slow down", new Headers());
    await expect(run([{ throws: limited }])).rejects.toBe(limited);

    const once = await run([{ throws: new SyntaxError("bad tool input") }, { text: "Recovered." }]);
    expect(once.requests).toHaveLength(2);
    expect(once.events).toEqual([{ t: "text", v: "Recovered." }]);

    await expect(run([{ throws: new SyntaxError("again") }])).rejects.toBeInstanceOf(SyntaxError);
  });

  it("stops quietly when the person went away", async () => {
    const { stats, events } = await run([{ throws: new Anthropic.APIUserAbortError() }]);
    expect(stats.stop).toBe("aborted");
    expect(events).toEqual([]);
  });

  it("puts failures in plain words, never the API's own message", () => {
    const cases: Array<[unknown, string]> = [
      [new Anthropic.RateLimitError(429, {}, "secret detail", new Headers()), "busy right now"],
      [
        new Anthropic.AuthenticationError(401, {}, "secret detail", new Headers()),
        "not set up correctly",
      ],
      [new Anthropic.BadRequestError(400, {}, "secret detail", new Headers()), "another way"],
      [
        new Anthropic.InternalServerError(500, {}, "secret detail", new Headers()),
        "Try again in a moment",
      ],
      [new Error("secret detail"), "Try again in a moment"],
    ];
    for (const [err, words] of cases) {
      const out = failureWords(err);
      expect(out.words).toContain(words);
      expect(out.words).not.toContain("secret");
    }
  });
});
