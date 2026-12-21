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

interface ListedTool {
  name: string;
  description?: unknown;
  inputSchema?: { type?: unknown; required?: unknown };
  annotations?: { readOnlyHint?: unknown; destructiveHint?: unknown };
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
    }
  });

  it("gives every tool a real description and a token_id input", async () => {
    for (const tool of await listTools()) {
      expect(typeof tool.description, `${tool.name}: description`).toBe("string");
      expect((tool.description as string).length, `${tool.name}: description`).toBeGreaterThan(80);
      expect(tool.inputSchema?.type, `${tool.name}: inputSchema.type`).toBe("object");
      expect(tool.inputSchema?.required, `${tool.name}: required`).toContain("token_id");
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
