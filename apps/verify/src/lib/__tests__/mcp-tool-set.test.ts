import { describe, expect, it } from "vitest";

import { handleMessage } from "../mcp/protocol";
import { HANDLER_NAMES, TOOLS, TOOL_NAMES, isKnownTool } from "../mcp/tools";

/**
 * THE GUARD, in CI.
 *
 * The MCP server on this host answers anyone, with no key. "It cannot change
 * anything" is true only while its tool set stays exactly these three reads.
 * scripts/test-mcp.ts checks that against a running server, by hand. This file
 * checks the same thing on every pull request, through the same dispatcher the
 * route calls (handleMessage), with no server, no network and no chain read.
 *
 * If you are here because this test fails after you added a tool: that is the
 * control working. Editing EXPECTED_TOOLS is editing the security boundary. A
 * new tool needs its own security review first, not a longer list here.
 */
const EXPECTED_TOOLS = ["check_flagged", "get_lifecycle_history", "verify_asset"];

/** Same list as scripts/test-mcp.ts: the leading verb of a tool that changes something. */
const MUTATING_VERBS = [
  "transfer",
  "flag",
  "unflag",
  "mint",
  "burn",
  "claim",
  "bind",
  "unbind",
  "activate",
  "deactivate",
  "recycle",
  "resolve",
  "write",
  "send",
  "sign",
  "approve",
  "revoke",
  "set",
  "update",
  "create",
  "delete",
  "execute",
  "submit",
];

/**
 * The other way round: the only leading verbs a tool on this server may have.
 * The list above only knows the verbs somebody thought of; a tool named
 * start_return or report_stolen leads with none of them. A new tool has to
 * lead with a verb that reads, whatever EXPECTED_TOOLS says by then.
 */
const READING_VERBS = ["check", "get", "verify", "list", "read", "search"];

interface ListedTool {
  name: string;
  description?: unknown;
  inputSchema?: {
    type?: unknown;
    required?: unknown;
    properties?: Record<string, unknown>;
    additionalProperties?: unknown;
  };
  annotations?: { readOnlyHint?: unknown; destructiveHint?: unknown };
}

/** One JSON-RPC request through the real dispatcher; the body it answers with. */
async function ask(method: string, params?: Record<string, unknown>) {
  const outcome = await handleMessage({ jsonrpc: "2.0", id: 7, method, params });
  if (outcome.kind !== "respond") throw new Error(`${method} got no answer`);
  return outcome.body;
}

/** What a client sees: tools/list through the real dispatcher. */
async function listTools(): Promise<ListedTool[]> {
  const outcome = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  if (outcome.kind !== "respond" || !("result" in outcome.body)) {
    throw new Error("tools/list did not answer with a result");
  }
  return (outcome.body.result as { tools: ListedTool[] }).tools;
}

function sorted(names: readonly string[]): string[] {
  return [...names].sort();
}

describe("public MCP server: the tool set is closed and read-only", () => {
  it("lists exactly the three read tools", async () => {
    const tools = await listTools();
    expect(tools).toHaveLength(3);
    expect(sorted(tools.map((tool) => tool.name))).toEqual(EXPECTED_TOOLS);
  });

  it("dispatches exactly the tools it lists (no unlisted handler)", () => {
    expect(sorted(HANDLER_NAMES)).toEqual(EXPECTED_TOOLS);
    expect(sorted(TOOL_NAMES)).toEqual(EXPECTED_TOOLS);
    expect(sorted(TOOLS.map((tool) => tool.name))).toEqual(EXPECTED_TOOLS);
    for (const name of EXPECTED_TOOLS) expect(isKnownTool(name)).toBe(true);
  });

  it("marks every tool read-only and not destructive", async () => {
    for (const tool of await listTools()) {
      expect(tool.annotations?.readOnlyHint, `${tool.name}: readOnlyHint`).toBe(true);
      expect(tool.annotations?.destructiveHint, `${tool.name}: destructiveHint`).toBe(false);
    }
  });

  it("has no tool whose name leads with a verb that changes something", async () => {
    for (const tool of await listTools()) {
      const verb = tool.name.split("_")[0];
      expect(MUTATING_VERBS, `${tool.name} leads with "${verb}"`).not.toContain(verb);
      expect(READING_VERBS, `${tool.name} leads with "${verb}"`).toContain(verb);
    }
  });

  it("gives every tool a real description", async () => {
    for (const tool of await listTools()) {
      expect(typeof tool.description, `${tool.name}: description`).toBe("string");
      expect((tool.description as string).length, `${tool.name}: description`).toBeGreaterThan(80);
    }
  });

  // A tool can also grow by a parameter: "report: true" on check_flagged would
  // leave the three names and the read-only marks as they are. Every tool
  // takes the item's number and nothing else, and says so.
  it("takes one input, token_id, and declares that it takes no other", async () => {
    for (const tool of await listTools()) {
      expect(tool.inputSchema?.type, `${tool.name}: inputSchema.type`).toBe("object");
      expect(Object.keys(tool.inputSchema?.properties ?? {}), `${tool.name}: properties`).toEqual([
        "token_id",
      ]);
      expect(tool.inputSchema?.required, `${tool.name}: required`).toEqual(["token_id"]);
      expect(tool.inputSchema?.additionalProperties, `${tool.name}: additionalProperties`).toBe(
        false,
      );
    }
  });

  it("refuses a call to any tool outside the set, before any handler runs", async () => {
    const outside = [
      "transfer_asset",
      "flag_asset",
      "mint_token",
      "claim_asset",
      "bind_tag",
      "resolve_flag",
      "toString",
      "constructor",
      "__proto__",
    ];
    for (const name of outside) {
      expect(isKnownTool(name), name).toBe(false);
      const outcome = await handleMessage({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name, arguments: { token_id: "1" } },
      });
      if (outcome.kind !== "respond" || !("error" in outcome.body)) {
        throw new Error(`tools/call ${name} was not refused`);
      }
      expect(outcome.body.error.code, name).toBe(-32602);
      const data = outcome.body.error.data as { available_tools?: string[] } | undefined;
      expect(sorted(data?.available_tools ?? []), name).toEqual(EXPECTED_TOOLS);
    }
  });
});

/**
 * Tools are not the only way a server like this could grow. A new protocol
 * method (reading a resource, getting a prompt, running a task) or a new
 * capability would leave the tool list exactly as it is. So the protocol
 * surface is pinned too: tools is the one capability, and the server answers
 * four methods and no other.
 */
describe("public MCP server: tools are the only thing it offers", () => {
  it("advertises one capability, tools, and says the list does not change", async () => {
    const body = await ask("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "t", version: "0" },
    });
    if (!("result" in body)) throw new Error("initialize did not answer with a result");
    const result = body.result as { capabilities?: unknown };
    expect(result.capabilities).toEqual({ tools: { listChanged: false } });
  });

  it("answers initialize, ping, tools/list and tools/call", async () => {
    for (const method of ["ping", "tools/list"]) {
      expect("result" in (await ask(method)), method).toBe(true);
    }
    // tools/call for a name outside the set is answered by tools/call itself
    // (invalid params), not as an unknown method.
    const call = await ask("tools/call", { name: "not_a_tool", arguments: {} });
    if (!("error" in call)) throw new Error("tools/call was not refused");
    expect(call.error.code).toBe(-32602);
  });

  it("answers no other method: every one of these is method not found", async () => {
    const others = [
      "resources/list",
      "resources/read",
      "resources/templates/list",
      "resources/subscribe",
      "resources/unsubscribe",
      "prompts/list",
      "prompts/get",
      "completion/complete",
      "logging/setLevel",
      "sampling/createMessage",
      "elicitation/create",
      "roots/list",
      "tasks/list",
      "tasks/get",
      "tasks/result",
      "tasks/cancel",
      "tools/register",
      "tools/update",
      "asset/report",
      "asset/transfer",
      "toString",
      "constructor",
    ];
    for (const method of others) {
      const body = await ask(method, { name: "verify_asset", arguments: { token_id: "1" } });
      if (!("error" in body)) throw new Error(`${method} was answered`);
      expect(body.error.code, method).toBe(-32601);
    }
  });
});
