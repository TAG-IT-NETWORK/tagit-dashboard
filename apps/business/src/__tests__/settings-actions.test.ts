import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Settings switch for confirming Ask TAG IT's drafts: who may turn it on,
 * and what it stores (a cookie on that person's browser, nothing else).
 */

const request = vi.hoisted(() => ({ loadBrand: vi.fn() }));
const jar = vi.hoisted(() => ({ set: vi.fn(), delete: vi.fn() }));

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/brand-request", () => request);
vi.mock("next/headers", () => ({ cookies: async () => jar }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

const { setChatConfirm } = await import("@/app/(brand)/settings/actions");

const signedIn = (role: "viewer" | "operator" | "admin") =>
  request.loadBrand.mockResolvedValue({
    session: { email: "boss@visora.test", role, brandId: "visora" },
    profile: { name: "Visora", nameKnown: true, logoUrl: null },
  });
const form = (on: string) => {
  const data = new FormData();
  data.set("on", on);
  return data;
};
const OFF = { on: false, problem: null };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
  vi.stubEnv("ASSISTANT_CONFIRM", "on");
  signedIn("admin");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the Confirm switch in Settings", () => {
  it("lets a Manager turn it on, as an http-only cookie for a year", async () => {
    expect(await setChatConfirm(OFF, form("on"))).toEqual({ on: true, problem: null });
    expect(jar.set).toHaveBeenCalledWith(
      "tagit_ask_confirm",
      "on",
      expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 31_536_000 }),
    );
  });

  it("lets a Manager turn it off again", async () => {
    expect(await setChatConfirm({ on: true, problem: null }, form("off"))).toEqual(OFF);
    expect(jar.delete).toHaveBeenCalledWith("tagit_ask_confirm");
    expect(jar.set).not.toHaveBeenCalled();
  });

  it.each([["viewer"], ["operator"]] as const)(
    "refuses the role %s and stores nothing",
    async (role) => {
      signedIn(role);
      const out = await setChatConfirm(OFF, form("on"));
      expect(out).toMatchObject({ on: false, problem: expect.stringMatching(/Manager/) });
      expect(jar.set).not.toHaveBeenCalled();
    },
  );

  it("stores nothing while TAG IT's switch or the assistant is off", async () => {
    for (const [name, value] of [
      ["ASSISTANT_CONFIRM", ""],
      ["ANTHROPIC_API_KEY", ""],
    ] as const) {
      vi.stubEnv("ASSISTANT_CONFIRM", "on");
      vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
      vi.stubEnv(name, value);
      const out = await setChatConfirm(OFF, form("on"));
      expect(out, name).toMatchObject({
        on: false,
        problem: expect.stringMatching(/not available/),
      });
    }
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("sends someone who is not signed in to sign in", async () => {
    request.loadBrand.mockResolvedValue(null);
    await expect(setChatConfirm(OFF, form("on"))).rejects.toThrow(/^REDIRECT \/signin/);
    expect(jar.set).not.toHaveBeenCalled();
  });
});
