import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Ask TAG IT route: who may ask, what is accepted, and what comes back.
 * The answer loop itself is faked here (it has its own tests).
 */

const request = vi.hoisted(() => ({ loadBrand: vi.fn() }));
const loop = vi.hoisted(() => ({ runAssistant: vi.fn() }));

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/brand-request", () => request);
vi.mock("@/lib/assistant/run", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/assistant/run")>()),
  runAssistant: loop.runAssistant,
}));

const { POST } = await import("@/app/api/assistant/route");
const { MAX_BODY_BYTES } = await import("@/lib/assistant/limits");

const SESSION = { email: "boss@visora.test", role: "viewer", brandId: "visora" };

function ask(body: unknown, headers: Record<string, string> = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return POST(
    new Request("https://pro.tagit.network/api/assistant", {
      method: "POST",
      headers: {
        origin: "https://pro.tagit.network",
        host: "pro.tagit.network",
        "content-type": "application/json",
        "content-length": String(text.length),
        ...headers,
      },
      body: text,
    }),
  );
}

const QUESTION = { messages: [{ role: "user", text: "How many taps this week?" }] };

async function events(res: Response) {
  return (await res.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
  vi.spyOn(console, "info").mockImplementation(() => {});
  request.loadBrand.mockResolvedValue({
    session: SESSION,
    profile: { name: "Visora", nameKnown: true, logoUrl: null },
  });
  loop.runAssistant.mockImplementation(async ({ emit }) => {
    emit({ t: "step", v: "Read your taps" });
    emit({ t: "text", v: "12 taps." });
    return {
      rounds: 2,
      toolCalls: 1,
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      stop: "end_turn",
    };
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("who may ask", () => {
  it("is closed when no key is set", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect((await ask(QUESTION)).status).toBe(503);
    expect(loop.runAssistant).not.toHaveBeenCalled();
  });

  it("refuses a request from another site, before reading the session", async () => {
    const res = await ask(QUESTION, { origin: "https://evil.test" });
    expect(res.status).toBe(403);
    expect(request.loadBrand).not.toHaveBeenCalled();
  });

  it("refuses someone who is not a brand session", async () => {
    request.loadBrand.mockResolvedValue(null);
    expect((await ask(QUESTION)).status).toBe(401);
    expect(loop.runAssistant).not.toHaveBeenCalled();
  });
});

describe("what is accepted", () => {
  it("refuses a body that is not a conversation, or too large", async () => {
    for (const body of ["not json", { messages: [{ role: "system", text: "x" }] }, {}]) {
      expect((await ask(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await ask(QUESTION, { "content-length": String(MAX_BODY_BYTES + 1) })).status).toBe(
      413,
    );
    expect(loop.runAssistant).not.toHaveBeenCalled();
  });
});

describe("the answer", () => {
  it("streams the loop's events, then done, for the session's brand", async () => {
    const res = await ask(QUESTION);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await events(res)).toEqual([
      { t: "step", v: "Read your taps" },
      { t: "text", v: "12 taps." },
      { t: "done" },
    ]);
    expect(loop.runAssistant).toHaveBeenCalledWith(
      expect.objectContaining({
        session: SESSION,
        brandName: "Visora",
        turns: [{ role: "user", text: "How many taps this week?" }],
        model: "claude-opus-5-5",
        effort: "medium",
        confirm: false,
      }),
    );
  });

  it("puts a failure in plain words and logs no text", async () => {
    loop.runAssistant.mockRejectedValue(new Error("upstream said something secret"));
    const res = await ask({ messages: [{ role: "user", text: "My private question" }] });
    const out = await events(res);
    expect(out).toEqual([{ t: "error", v: expect.stringContaining("Try again in a moment") }]);
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    expect(logged).not.toContain("private question");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain("boss@visora.test");
  });
});

describe("how often", () => {
  it("allows 20 questions per person in ten minutes, then answers 429", async () => {
    // Earlier tests in this file asked 3 times with this session.
    request.loadBrand.mockResolvedValue({
      session: { ...SESSION, email: "fresh@visora.test" },
      profile: { name: "Visora", nameKnown: true, logoUrl: null },
    });
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await ask(QUESTION)).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe("more limits", () => {
  const as = (email: string, brandId = "visora") =>
    request.loadBrand.mockResolvedValue({
      session: { ...SESSION, email, brandId },
      profile: { name: "Brand", nameKnown: true, logoUrl: null },
    });

  it("turns Confirm on only for a Manager with both switches on", async () => {
    const cases: Array<[string, "viewer" | "admin", string | undefined, boolean]> = [
      ["on", "admin", "tagit_ask_confirm=on", true],
      ["on", "admin", undefined, false],
      ["on", "viewer", "tagit_ask_confirm=on", false],
      ["", "admin", "tagit_ask_confirm=on", false],
    ];
    for (const [env, role, cookie, expected] of cases) {
      vi.clearAllMocks();
      vi.stubEnv("ASSISTANT_CONFIRM", env);
      request.loadBrand.mockResolvedValue({
        session: {
          ...SESSION,
          email: `switch-${env}-${role}-${cookie ?? "none"}@visora.test`,
          role,
        },
        profile: { name: "Visora", nameKnown: true, logoUrl: null },
      });
      await events(await ask(QUESTION, cookie ? { cookie } : {}));
      expect(loop.runAssistant, `${env} ${role} ${cookie}`).toHaveBeenCalledWith(
        expect.objectContaining({ confirm: expected }),
      );
    }
  });

  it("runs one answer at a time per person", async () => {
    as("busy@visora.test");
    let release = () => {};
    loop.runAssistant.mockImplementationOnce(
      () =>
        new Promise(
          (resolve) =>
            (release = () =>
              resolve({
                rounds: 0,
                toolCalls: 0,
                inputTokens: 0,
                outputTokens: 0,
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
                stop: "end_turn",
              })),
        ),
    );
    const first = await ask(QUESTION);
    const second = await ask(QUESTION);
    expect(second.status).toBe(429);
    expect(await second.json()).toMatchObject({ error: "ONE_AT_A_TIME" });
    release();
    await first.text();
    expect((await ask(QUESTION)).status).toBe(200);
  });

  it("allows 60 questions per brand in ten minutes, across its people", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) {
      as(`p${Math.floor(i / 15)}@other.test`, "otherbrand");
      statuses.push((await ask(QUESTION)).status);
    }
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
  });

  it("refuses an over-size body that does not say its length", async () => {
    as("big@visora.test");
    const big = JSON.stringify({
      messages: [{ role: "user", text: "x".repeat(MAX_BODY_BYTES + 10) }],
    });
    const res = await POST(
      new Request("https://pro.tagit.network/api/assistant", {
        method: "POST",
        headers: { origin: "https://pro.tagit.network", host: "pro.tagit.network" },
        body: new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode(big));
            c.close();
          },
        }),
        duplex: "half",
      } as RequestInit),
    );
    expect(res.status).toBe(413);
    expect(loop.runAssistant).not.toHaveBeenCalled();
  });
});

describe("a file added to a question", () => {
  it("passes the file on and logs its size, never its name or content", async () => {
    request.loadBrand.mockResolvedValue({
      session: { ...SESSION, email: "files@visora.test" },
      profile: { name: "Visora", nameKnown: true, logoUrl: null },
    });
    const file = { name: "secret-plan.csv", text: "product,quantity\nHidden Wayfarer,40\n" };
    const res = await ask({ messages: [{ role: "user", text: "Look", file }] });
    expect(res.status).toBe(200);
    await events(res);
    expect(loop.runAssistant).toHaveBeenCalledWith(
      expect.objectContaining({ turns: [{ role: "user", text: "Look", file }] }),
    );
    const line = JSON.parse(String(vi.mocked(console.info).mock.calls.at(-1)![0]));
    expect(line).toMatchObject({ msg: "assistant", fileBytes: file.text.length });
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    expect(logged).not.toContain("secret-plan");
    expect(logged).not.toContain("Hidden Wayfarer");
  });

  it("refuses a file it does not accept", async () => {
    request.loadBrand.mockResolvedValue({
      session: { ...SESSION, email: "files2@visora.test" },
      profile: { name: "Visora", nameKnown: true, logoUrl: null },
    });
    const res = await ask({
      messages: [{ role: "user", text: "Look", file: { name: "run.xlsx", text: "x" } }],
    });
    expect(res.status).toBe(400);
    expect(loop.runAssistant).not.toHaveBeenCalled();
  });
});
