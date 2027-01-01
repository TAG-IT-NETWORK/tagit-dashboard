import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /mcp: the tool budget.
 *
 * /mcp has two budgets per IP (see @/lib/rate-limit). The middleware counts
 * every POST. This route counts tool calls, the only messages that read the
 * chain, so that the handshake, the tool list and a ping (which read nothing,
 * and which a hosted assistant sends before every conversation, from its
 * vendor's shared addresses) do not spend the budget that protects the reads.
 *
 * The limiter is a stand-in the test can watch. The route, the dispatcher and
 * the tools are the real code; the one chain read is a stand-in that must not
 * be reached when a call is refused.
 */

const limiter = vi.hoisted(() => ({ hit: vi.fn() }));
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  createRateLimitStore: () => limiter,
}));

const chain = vi.hoisted(() => ({ readRecord: vi.fn(), buildVerdict: vi.fn() }));
vi.mock("@/lib/verdict", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/verdict")>()),
  readRecord: chain.readRecord,
  buildVerdict: chain.buildVerdict,
}));

import { POST } from "@/app/mcp/route";
import { MCP_RATE_LIMIT, MCP_TOOL_RATE_LIMIT, READ_RATE_LIMIT } from "@/lib/rate-limit";

const NOT_FOUND = {
  ok: false,
  status: 404,
  code: "ASSET_NOT_FOUND",
  message: "no on-chain record for this token id",
};

function post(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return POST(
    new Request("https://verify.tagit.network/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.7",
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

const toolCall = (id: unknown = 1, name = "check_flagged") => ({
  jsonrpc: "2.0",
  id,
  method: "tools/call",
  params: { name, arguments: { token_id: "66" } },
});

beforeEach(() => {
  limiter.hit.mockReset().mockResolvedValue({ allowed: true, remaining: 59, resetSeconds: 60 });
  chain.readRecord.mockReset().mockResolvedValue(NOT_FOUND);
  chain.buildVerdict.mockReset().mockResolvedValue(NOT_FOUND);
});

describe("the two budgets", () => {
  it("are 300 requests of any kind and 60 tool calls, per IP per minute", () => {
    expect(MCP_RATE_LIMIT).toBe(300);
    expect(MCP_TOOL_RATE_LIMIT).toBe(60);
  });

  it("the tool budget is never larger than the one in front of it, nor than a page read's", () => {
    expect(MCP_TOOL_RATE_LIMIT).toBeLessThanOrEqual(MCP_RATE_LIMIT);
    expect(MCP_TOOL_RATE_LIMIT).toBeLessThanOrEqual(READ_RATE_LIMIT);
  });

  // One tool call in a fresh conversation comes with about four requests
  // around it. With less room than that, callers would hit the outer budget
  // before the tool budget, which is the one meant to bind.
  it("the outer budget leaves room for a whole conversation around every tool call", () => {
    expect(MCP_RATE_LIMIT).toBeGreaterThanOrEqual(MCP_TOOL_RATE_LIMIT * 5);
  });
});

describe("messages that read nothing do not spend the tool budget", () => {
  it.each([
    [
      "initialize",
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "t", version: "0" },
        },
      },
      200,
    ],
    ["the notification after it", { jsonrpc: "2.0", method: "notifications/initialized" }, 202],
    ["tools/list", { jsonrpc: "2.0", id: 2, method: "tools/list" }, 200],
    ["ping", { jsonrpc: "2.0", id: 3, method: "ping" }, 200],
    ["a probe for a newer protocol", { jsonrpc: "2.0", id: 4, method: "server/discover" }, 200],
    ["a method that does not exist", { jsonrpc: "2.0", id: 5, method: "resources/list" }, 200],
    ["a client's own response", { jsonrpc: "2.0", id: 6, result: {} }, 202],
    ["a batch", [toolCall(1), toolCall(2)], 400],
    ["a body that is not JSON", "{not json", 400],
    ["a message with no method", { jsonrpc: "2.0", id: 7 }, 200],
    // JSON that is not an object at all: answered as an invalid request, not a crash.
    ["a body that is null", null, 200],
    ["a body that is a number", 5, 200],
    ["a body that is the text tools/call", '"tools/call"', 200],
    ["a body that is true", true, 200],
  ])("%s", async (_name, body, status) => {
    const res = await post(body);

    expect(res.status).toBe(status);
    expect(limiter.hit).not.toHaveBeenCalled();
    expect(res.headers.get("x-tool-ratelimit-limit")).toBeNull();
  });

  it("a whole conversation's opening costs nothing, however often it is repeated", async () => {
    for (let i = 0; i < 100; i += 1) {
      await post({ jsonrpc: "2.0", id: i, method: "tools/list" });
      await post({ jsonrpc: "2.0", id: i, method: "ping" });
    }

    expect(limiter.hit).not.toHaveBeenCalled();
  });
});

describe("JSON that is not a message", () => {
  it.each([
    ["null", null],
    ["a number", 5],
    ["true", true],
  ])("%s is an invalid request, answered in JSON-RPC", async (_name, body) => {
    const res = await post(body);

    expect(res.status).toBe(200);
    expect((await res.json()).error.code).toBe(-32600);
    expect(limiter.hit).not.toHaveBeenCalled();
  });
});

describe("a tool call spends the tool budget", () => {
  it("is counted once, against this caller's own tool bucket", async () => {
    const res = await post(toolCall());

    expect(res.status).toBe(200);
    expect(limiter.hit).toHaveBeenCalledExactlyOnceWith("rl:mcp-tool:203.0.113.7", 60, 60);
  });

  it("two callers have two buckets", async () => {
    await post(toolCall(), { "x-forwarded-for": "203.0.113.7" });
    await post(toolCall(), { "x-forwarded-for": "198.51.100.9" });

    expect(limiter.hit.mock.calls.map((c) => c[0])).toEqual([
      "rl:mcp-tool:203.0.113.7",
      "rl:mcp-tool:198.51.100.9",
    ]);
  });

  it("says what is left, under its own header names", async () => {
    limiter.hit.mockResolvedValue({ allowed: true, remaining: 41, resetSeconds: 17 });

    const res = await post(toolCall());

    expect(res.headers.get("x-tool-ratelimit-limit")).toBe("60");
    expect(res.headers.get("x-tool-ratelimit-remaining")).toBe("41");
    expect(res.headers.get("x-tool-ratelimit-reset")).toBe("17");
    // The middleware writes x-ratelimit-* for its own budget; the route must not.
    expect(res.headers.get("x-ratelimit-limit")).toBeNull();
  });

  it.each([
    ["a tool that does not exist", toolCall(1, "transfer_asset")],
    [
      "a call with no arguments",
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "verify_asset" } },
    ],
    ["a call with no params at all", { jsonrpc: "2.0", id: 1, method: "tools/call" }],
    [
      "a call sent as a notification",
      { jsonrpc: "2.0", method: "tools/call", params: { name: "verify_asset" } },
    ],
  ])("%s is counted too: guessing is not free", async (_name, body) => {
    await post(body);

    expect(limiter.hit).toHaveBeenCalledTimes(1);
  });

  it("still answers the call", async () => {
    const res = await post(toolCall(9));
    const body = await res.json();

    expect(body.id).toBe(9);
    expect(body.result.isError).toBe(true);
    expect(body.result.structuredContent.error.code).toBe("ASSET_NOT_FOUND");
    expect(chain.readRecord).toHaveBeenCalledTimes(1);
  });
});

describe("over the tool budget", () => {
  beforeEach(() => {
    limiter.hit.mockResolvedValue({ allowed: false, remaining: 0, resetSeconds: 23 });
  });

  it("answers 429 with a JSON-RPC error a client can read, and reads nothing", async () => {
    const res = await post(toolCall(7));
    const body = await res.json();

    expect(res.status).toBe(429);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(body).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: {
        code: -32000,
        message:
          "Too many tool calls: this public MCP endpoint allows 60 tool calls per 60s per IP. " +
          "Retry in 23s.",
      },
    });
    expect(chain.readRecord).not.toHaveBeenCalled();
    expect(chain.buildVerdict).not.toHaveBeenCalled();
  });

  it("says when to come back, and may not be stored", async () => {
    const res = await post(toolCall());

    expect(res.headers.get("retry-after")).toBe("23");
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
    expect(res.headers.get("x-tool-ratelimit-remaining")).toBe("0");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it.each([
    ["a number", 7, 7],
    ["a text", "call-7", "call-7"],
    ["nothing", undefined, null],
    ["an object", { a: 1 }, null],
    ["a list", [1], null],
  ])("echoes the caller's id when it is %s", async (_name, id, echoed) => {
    // Spread, not toolCall(id): an id of `undefined` must leave the field out.
    const res = await post({ ...toolCall(), id });

    expect((await res.json()).id).toBe(echoed);
  });

  it("answers in the protocol version the caller is speaking", async () => {
    const res = await post(toolCall(), { "mcp-protocol-version": "2025-11-25" });

    expect(res.status).toBe(429);
    expect(res.headers.get("mcp-protocol-version")).toBe("2025-11-25");
  });

  it("does not refuse the messages that read nothing", async () => {
    const list = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const ping = await post({ jsonrpc: "2.0", id: 2, method: "ping" });

    expect(list.status).toBe(200);
    expect(ping.status).toBe(200);
  });
});

describe("a limiter that fails does not take the server down", () => {
  it("the call is answered as if it were allowed", async () => {
    limiter.hit.mockRejectedValue(new Error("store unreachable"));

    const res = await post(toolCall(3));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.id).toBe(3);
    expect(res.headers.get("x-tool-ratelimit-limit")).toBeNull();
  });
});

describe("what was there before is unchanged", () => {
  it("a version this server does not speak is still refused before anything is counted", async () => {
    const res = await post(toolCall(), { "mcp-protocol-version": "2026-07-28" });

    expect(res.status).toBe(400);
    expect(limiter.hit).not.toHaveBeenCalled();
  });

  it("a body that declares itself oversized is refused without being read", async () => {
    const request = new Request("https://verify.tagit.network/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": String(64 * 1024 + 1) },
      body: JSON.stringify(toolCall()),
    });
    const read = vi.spyOn(request, "text");

    const early = await POST(request);

    expect(early.status).toBe(413);
    expect(read).not.toHaveBeenCalled();
    expect(request.bodyUsed).toBe(false);
  });

  it("a body that declares itself oversized is refused before anything is counted", async () => {
    const res = await post(toolCall(), { "content-length": String(64 * 1024 + 1) });

    expect(res.status).toBe(413);
    expect((await res.json()).error.message).toMatch(/exceeds 65536 bytes/);
    expect(limiter.hit).not.toHaveBeenCalled();
    expect(chain.readRecord).not.toHaveBeenCalled();
  });

  it.each([
    ["exactly at the limit", String(64 * 1024)],
    ["not a number", "lots"],
    ["empty", ""],
  ])("a declared length that is %s does not refuse a small body", async (_name, length) => {
    const res = await post(toolCall(), { "content-length": length });

    expect(res.status).toBe(200);
  });

  it("the limit is in bytes: text that is short in characters and long in bytes is refused", async () => {
    // 30,000 characters, 90,000 bytes, and no declared length.
    const res = await post(JSON.stringify({ ...toolCall(), pad: "測".repeat(30_000) }));

    expect(res.status).toBe(413);
    expect(limiter.hit).not.toHaveBeenCalled();
  });

  it("a body of exactly the limit is read", async () => {
    const message = { ...toolCall(), pad: "" };
    const room = 64 * 1024 - JSON.stringify(message).length;
    const res = await post(JSON.stringify({ ...message, pad: "x".repeat(room) }));

    expect(res.status).toBe(200);
  });

  it("an oversized body is still refused before anything is counted", async () => {
    const res = await post(JSON.stringify({ ...toolCall(), pad: "x".repeat(70_000) }));

    expect(res.status).toBe(413);
    expect(limiter.hit).not.toHaveBeenCalled();
  });
});
