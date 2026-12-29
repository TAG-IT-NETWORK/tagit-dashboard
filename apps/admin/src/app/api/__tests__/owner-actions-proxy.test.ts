// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { evaluateAccess } from "@/lib/rbac";

/**
 * /api/catalog-proxy/assets/:tokenId/owner-actions: what an owner did with an
 * item in the app, with the owner's own words. Services gives those words on
 * its staff route only, so this proxy must call that one, with the server's
 * key and the caller's brand, and never the public one.
 */

const authState: { session: unknown } = { session: null };
vi.mock("@/auth", () => ({ auth: vi.fn(async () => authState.session) }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }));

const STAFF = { user: { email: "staff@example.com", role: "viewer", businessId: null } };
const BRAND_USER = { user: { email: "boss@acme.example", role: "admin", businessId: "acme" } };

const WORDS = "Lost near Example Street, police case 00-1234";
const answer = { status: 200, body: {} as unknown };
const services = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json(answer.body, { status: answer.status }),
);

async function get(tokenId: string) {
  const { GET } = await import("../catalog-proxy/assets/[tokenId]/owner-actions/route");
  return GET(new Request(`http://admin.local/api/catalog-proxy/assets/${tokenId}/owner-actions`), {
    params: Promise.resolve({ tokenId }),
  });
}

describe("/api/catalog-proxy/assets/:tokenId/owner-actions", () => {
  beforeEach(() => {
    authState.session = STAFF;
    answer.status = 200;
    answer.body = {
      ok: true,
      tokenId: "55",
      actions: [{ id: 1, action: "flag", status: "executed", params: { reason: WORDS } }],
    };
    services.mockClear();
    vi.stubGlobal("fetch", services);
    vi.stubEnv("SERVICES_API_KEY", "server-key");
    vi.stubEnv("RELAYER_API_KEY", "relayer-key");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("asks the staff route with the server's key, and passes the owner's words on", async () => {
    const res = await get("55");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { actions: unknown[] }).actions).toEqual([
      { id: 1, action: "flag", status: "executed", params: { reason: WORDS } },
    ]);
    expect(services).toHaveBeenCalledTimes(1);
    const [url, init] = services.mock.calls[0]!;
    expect(new URL(url).pathname).toBe("/api/v1/admin/items/55/owner-actions");
    expect(init.method).toBe("GET");
    expect(init.cache).toBe("no-store");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer server-key");
    // A read never carries the key that can move items.
    expect(headers).not.toHaveProperty("x-relayer-key");
    expect(headers).not.toHaveProperty("x-business-id");
  });

  it("names the brand of a brand user, and passes on the 404 for another brand's item", async () => {
    authState.session = BRAND_USER;
    answer.status = 404;
    answer.body = { error: "NOT_FOUND" };
    const res = await get("55");
    expect(res.status).toBe(404);
    expect((services.mock.calls[0]![1].headers as Record<string, string>)["x-business-id"]).toBe(
      "acme",
    );
    // No second try on the public route: a refusal stays a refusal.
    expect(services).toHaveBeenCalledTimes(1);
  });

  it("refuses anything that is not an item number, before calling services", async () => {
    for (const id of ["x", "1e2", "-1", "1/../2"]) {
      expect((await get(id)).status, id).toBe(400);
    }
    expect(services).not.toHaveBeenCalled();
  });

  it("is closed to anyone who is not signed in", () => {
    const path = "/api/catalog-proxy/assets/55/owner-actions";
    expect(evaluateAccess(path, { authenticated: false, role: null, tenant: null }, "GET")).toBe(
      "signin",
    );
    expect(evaluateAccess(path, { authenticated: true, role: "viewer", tenant: null }, "GET")).toBe(
      "allow",
    );
  });
});
