import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const webhook = "https://leads.example.test/demo";
const source = "pro.tagit.network landing";

beforeEach(() => {
  vi.stubEnv("LEADS_WEBHOOK_URL", webhook);
  vi.stubEnv("NOTION_API_KEY", "");
  vi.stubEnv("NOTION_LEADS_PARENT_PAGE_ID", "");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function submit(fields: Record<string, unknown>) {
  // Sink settings are read at module load, after the test environment is in place.
  const { POST } = await import("../route");
  return POST(
    new NextRequest("https://pro.example.test/api/demo-request", {
      method: "POST",
      body: JSON.stringify({
        name: "Jane Doe",
        email: "jane@example.com",
        company: "Acme Goods",
        ...fields,
      }),
    }),
  );
}

it.each([
  ["Pilot", source + " (Pilot)"],
  ["Growth", source + " (Growth)"],
  ["Enterprise", source + " (Enterprise)"],
  [undefined, source],
  ["Unknown", source],
])("only adds a known plan to the lead source (plan %s)", async (plan, expected) => {
  const response = await submit({ plan });
  expect(response.ok).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = vi.mocked(fetch).mock.calls[0];
  expect(url).toBe(webhook);
  expect(JSON.parse(String(init?.body)).source).toBe(expected);
});

it("silently ignores a filled honeypot even with a valid plan", async () => {
  const response = await submit({ plan: "Pilot", website: "example.test" });
  await expect(response.json()).resolves.toEqual({ ok: true });
  expect(fetch).not.toHaveBeenCalled();
});
