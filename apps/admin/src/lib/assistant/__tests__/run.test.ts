// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import {
  runAssistant,
  staffContext,
  type AssistantEvent,
  type StreamFn,
} from "@/lib/assistant/run";
import type { AssistantReads, Staff } from "@/lib/assistant/server";

/**
 * ADMIN-AI-1: the answer loop with a fake model. It offers each person only
 * their tools, turns a draft tool call into a card, and never writes.
 */

const PLATFORM: Staff = {
  email: "a@tagit.test",
  role: "admin",
  platformAdmin: true,
  actingBrand: null,
};
const VIEWER: Staff = {
  email: "v@tagit.test",
  role: "viewer",
  platformAdmin: false,
  actingBrand: null,
};

type Reply = { content: unknown[]; stop_reason: string };

/** A fake stream that plays `replies` in order and records each request. */
function fakeModel(replies: Reply[]) {
  const requests: Array<Record<string, unknown>> = [];
  const stream: StreamFn = (params) => {
    requests.push(structuredClone(params) as unknown as Record<string, unknown>);
    const reply = replies.shift()!;
    const listeners: Array<(d: string) => void> = [];
    return {
      on: (_event, listener) => listeners.push(listener),
      finalMessage: async () => {
        for (const block of reply.content as Array<{ type: string; text?: string }>) {
          if (block.type === "text") listeners.forEach((l) => l(block.text!));
        }
        return {
          content: reply.content,
          stop_reason: reply.stop_reason,
          usage: { input_tokens: 10, output_tokens: 5 },
        } as never;
      },
    };
  };
  return { stream, requests };
}

const reads = (): AssistantReads => ({
  listBrands: vi.fn(async () => [{ id: "visora", name: "Visora" }]),
  listProducts: vi.fn(async () => []),
});

async function run(staff: Staff, replies: Reply[]) {
  const model = fakeModel(replies);
  const events: AssistantEvent[] = [];
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const stats = await runAssistant({
    stream: model.stream,
    staff,
    reads: reads(),
    turns: [{ role: "user", text: "Draft a brand: Aurora Skin" }],
    emit: (e) => events.push(e),
    model: "claude-opus-5-5",
    effort: "medium",
    now: new Date("2026-12-11T12:00:00Z"),
  });
  expect(fetchSpy).not.toHaveBeenCalled();
  fetchSpy.mockRestore();
  return { events, stats, requests: model.requests };
}

const toolUse = (name: string, input: unknown) => ({
  type: "tool_use",
  id: `tu_${name}`,
  name,
  input,
});

describe("the answer loop", () => {
  it("turns a draft_brand call into a card and writes nothing", async () => {
    const { events, stats, requests } = await run(PLATFORM, [
      {
        content: [toolUse("draft_brand", { name: "Aurora Skin", id: "aurora-skin" })],
        stop_reason: "tool_use",
      },
      {
        content: [{ type: "text", text: "Drafted Aurora Skin. Fill the form and press Add." }],
        stop_reason: "end_turn",
      },
    ]);
    expect(events).toEqual([
      { t: "step", v: "Drafted the brand Aurora Skin" },
      { t: "draft", v: { kind: "brand", name: "Aurora Skin", id: "aurora-skin" } },
      { t: "text", v: "Drafted Aurora Skin. Fill the form and press Add." },
    ]);
    expect(stats).toMatchObject({ rounds: 2, toolCalls: 1, drafts: 1 });
    expect((requests[0]!.tools as Array<{ name: string }>).map((t) => t.name)).toEqual([
      "list_brands",
      "draft_brand",
    ]);
  });

  it("sends a viewer's question with no tools, and refuses a tool call anyway", async () => {
    const { events, requests } = await run(VIEWER, [
      {
        content: [toolUse("draft_brand", { name: "Aurora", id: "aurora" })],
        stop_reason: "tool_use",
      },
      { content: [{ type: "text", text: "I can't draft that for you." }], stop_reason: "end_turn" },
    ]);
    expect(requests[0]!.tools).toBeUndefined();
    expect(events.some((e) => e.t === "draft")).toBe(false);
    const results = (requests[1]!.messages as Array<{ content: unknown }>)[2]!.content as Array<{
      is_error?: boolean;
    }>;
    expect(results[0]!.is_error).toBe(true);
  });

  it("shows no card for a draft the tool refused", async () => {
    const { events } = await run(PLATFORM, [
      {
        content: [
          toolUse("draft_brand", {
            name: "Aurora",
            id: "aurora",
            treasuryWallet: "0x" + "1".repeat(40),
          }),
        ],
        stop_reason: "tool_use",
      },
      { content: [{ type: "text", text: "Drafts never hold a wallet." }], stop_reason: "end_turn" },
    ]);
    expect(events.some((e) => e.t === "draft")).toBe(false);
  });

  it("tells the model who is asking and what they may draft", () => {
    expect(staffContext(PLATFORM, new Date("2026-12-11T00:00:00Z"))).toMatch(
      /not creating for any brand/,
    );
    expect(staffContext({ ...PLATFORM, actingBrand: "aurora-skin" }, new Date())).toMatch(
      /creating for the brand with the ID "aurora-skin"/,
    );
    expect(staffContext(VIEWER, new Date())).toMatch(/read-only/);
  });
});
