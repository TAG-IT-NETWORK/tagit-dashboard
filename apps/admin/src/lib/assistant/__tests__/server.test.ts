// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ADMIN-AI-1, server side: who the route treats as staff, and the two reads
 * the tools make (GET only, the acting brand's products only).
 */

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  cookie: { value: undefined as string | undefined },
  brandUpstream: vi.fn(),
  templatesUpstream: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "tagit_acting_brand" && mocks.cookie.value !== undefined
        ? { value: mocks.cookie.value }
        : undefined,
  }),
}));
vi.mock("@/lib/brand-proxy", () => ({ brandUpstream: mocks.brandUpstream }));
vi.mock("@/lib/server/templates-upstream", () => ({ templatesUpstream: mocks.templatesUpstream }));

const { loadStaff, serverReads, assistantEnabled, assistantModel } =
  await import("@/lib/assistant/server");

const user = (user: Record<string, unknown>) => mocks.auth.mockResolvedValue({ user });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cookie.value = undefined;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("loadStaff", () => {
  it("refuses a signed-out visitor", async () => {
    mocks.auth.mockResolvedValue(null);
    expect(await loadStaff()).toEqual({ ok: false, status: 401, error: "UNAUTHENTICATED" });
  });

  it("refuses a brand account, whatever its role", async () => {
    user({ email: "boss@brand.test", role: "admin", businessId: "visora" });
    expect(await loadStaff()).toMatchObject({ ok: false, status: 403 });
  });

  it("refuses a signed-in person with no role", async () => {
    user({ email: "new@tagit.test", role: null, businessId: null });
    expect(await loadStaff()).toMatchObject({ ok: false, status: 403 });
  });

  it("reads the acting brand for a platform admin", async () => {
    user({ email: "Admin@TagIt.test", role: "admin", businessId: null });
    mocks.cookie.value = "aurora-skin";
    expect(await loadStaff()).toEqual({
      ok: true,
      staff: {
        email: "admin@tagit.test",
        role: "admin",
        platformAdmin: true,
        actingBrand: "aurora-skin",
      },
    });
  });

  it("ignores the acting cookie for anyone below admin", async () => {
    user({ email: "op@tagit.test", role: "operator", businessId: null });
    mocks.cookie.value = "aurora-skin";
    expect(await loadStaff()).toMatchObject({
      ok: true,
      staff: { role: "operator", platformAdmin: false, actingBrand: null },
    });
  });

  it("ignores an acting cookie that is not a brand ID", async () => {
    user({ email: "admin@tagit.test", role: "admin", businessId: null });
    mocks.cookie.value = "aurora\r\nx-business-id: other";
    expect(await loadStaff()).toMatchObject({ ok: true, staff: { actingBrand: null } });
  });
});

describe("the reads", () => {
  const PLATFORM = {
    email: "a@tagit.test",
    role: "admin",
    platformAdmin: true,
    actingBrand: null,
  } as const;

  it("lists brands with a GET, as the platform", async () => {
    mocks.brandUpstream.mockResolvedValue({
      status: 200,
      body: { ok: true, businesses: [{ id: "visora", name: "Visora", treasuryWallet: "0xabc" }] },
    });
    expect(await serverReads.listBrands(PLATFORM)).toEqual([{ id: "visora", name: "Visora" }]);
    expect(mocks.brandUpstream).toHaveBeenCalledWith(
      { email: "a@tagit.test" },
      { method: "GET", path: "/api/v1/admin/businesses" },
    );
  });

  it("reads no brands for someone who is not a platform admin", async () => {
    const operator = { ...PLATFORM, role: "operator", platformAdmin: false } as const;
    expect(await serverReads.listBrands(operator)).toBeNull();
    expect(mocks.brandUpstream).not.toHaveBeenCalled();
  });

  it("lists only the acting brand's products, with a GET", async () => {
    mocks.templatesUpstream.mockResolvedValue({
      status: 200,
      body: {
        ok: true,
        templates: [
          { id: "t1", name: "Night Cream", businessId: "aurora-skin", status: "draft", version: 0 },
          {
            id: "t2",
            name: "Other Brand Watch",
            businessId: "visora",
            status: "published",
            version: 1,
          },
        ],
      },
    });
    expect(await serverReads.listProducts({ ...PLATFORM, actingBrand: "aurora-skin" })).toEqual([
      { name: "Night Cream", status: "draft" },
    ]);
    expect(mocks.templatesUpstream).toHaveBeenCalledWith("/api/v1/admin/templates");
  });

  it("reads no products while creating for no brand", async () => {
    expect(await serverReads.listProducts(PLATFORM)).toBeNull();
    expect(mocks.templatesUpstream).not.toHaveBeenCalled();
  });
});

describe("settings", () => {
  it("is off without a key, and falls back to the default model", () => {
    expect(assistantEnabled({})).toBe(false);
    expect(assistantEnabled({ ANTHROPIC_API_KEY: "  " })).toBe(false);
    expect(assistantEnabled({ ANTHROPIC_API_KEY: "k" })).toBe(true);
    expect(assistantModel({ ASSISTANT_MODEL: "something-else" })).toBe("claude-opus-5-5");
    expect(assistantModel({ ASSISTANT_MODEL: "claude-sonnet-5-5" })).toBe("claude-sonnet-5-5");
  });
});
