// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { evaluateAccess } from "@/lib/rbac";

/**
 * /api/catalog-proxy/clear-requests: owners' requests to clear a report. The
 * server's keys stay here; admins only; and no way to name an owner.
 */

const authState: { session: unknown } = { session: null };
vi.mock("@/auth", () => ({ auth: vi.fn(async () => authState.session) }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }));

const as = (role: string) => ({ user: { email: "ana@example.com", role, businessId: null } });
const services = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json({ ok: true, requests: [] }),
);

const list = async (query = "") =>
  (await import("../catalog-proxy/clear-requests/route")).GET(
    new Request(`http://admin.local/api/catalog-proxy/clear-requests${query}`),
  );
const post = async (verb: "approve" | "decline", id: string, body: unknown) => {
  const { POST } =
    verb === "approve"
      ? await import("../catalog-proxy/clear-requests/[id]/approve/route")
      : await import("../catalog-proxy/clear-requests/[id]/decline/route");
  const req = new Request("http://admin.local/x", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ id }) });
};
const sent = () => {
  const [url, init] = services.mock.calls[0]!;
  return {
    url: new URL(url),
    headers: init.headers as Record<string, string>,
    body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
  };
};

beforeEach(() => {
  authState.session = as("admin");
  services.mockClear();
  vi.stubGlobal("fetch", services);
  vi.stubEnv("SERVICES_API_KEY", "server-key");
  vi.stubEnv("RELAYER_API_KEY", "relayer-key");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("/api/catalog-proxy/clear-requests", () => {
  it("reads the open ones, or one item's, without the key that moves items", async () => {
    expect((await list()).status).toBe(200);
    expect(sent().url.pathname + sent().url.search).toBe("/api/v1/admin/clear-requests");
    expect(sent().headers).not.toHaveProperty("x-relayer-key");
    services.mockClear();
    await list("?tokenId=47");
    expect(sent().url.search).toBe("?tokenId=47");
    services.mockClear();
    for (const bad of ["?tokenId=0", "?tokenId=x", "?tokenId=1%262"])
      expect((await list(bad)).status).toBe(400);
    expect(services).not.toHaveBeenCalled();
  });

  it("approve sends the relayer key, the person, and at most two fields", async () => {
    expect(
      (await post("approve", "3", { customerConfirmed: true, note: " spoke to her " })).status,
    ).toBe(200);
    expect(sent().url.pathname).toBe("/api/v1/admin/clear-requests/3/approve");
    expect(sent().body).toEqual({ customerConfirmed: true, note: "spoke to her" });
    expect(sent().headers).toMatchObject({
      "x-relayer-key": "relayer-key",
      "x-actor": "ana@example.com",
    });
  });

  it("only a real true counts as 'I asked the customer'", async () => {
    for (const value of ["true", 1, null, undefined]) {
      services.mockClear();
      await post("approve", "3", { customerConfirmed: value });
      expect(sent().body).toEqual({ customerConfirmed: false });
    }
  });

  it("an owner named in an approve is refused before services is called", async () => {
    for (const field of ["newOwner", "owner", "recipient"]) {
      expect((await post("approve", "3", { [field]: `0x${"2".repeat(40)}` })).status).toBe(400);
    }
    expect(services).not.toHaveBeenCalled();
  });

  it("decline sends the reason and no relayer key, and needs a reason", async () => {
    await post("decline", "3", { reason: " Still missing ", newOwner: "0x1" });
    expect(sent().url.pathname).toBe("/api/v1/admin/clear-requests/3/decline");
    expect(sent().body).toEqual({ reason: "Still missing" });
    expect(sent().headers).not.toHaveProperty("x-relayer-key");
    services.mockClear();
    for (const bad of [{}, { reason: "  " }, { reason: 5 }, "not json"])
      expect((await post("decline", "3", bad)).status).toBe(400);
    for (const id of ["0", "x", "3/../4"]) {
      expect((await post("decline", id, { reason: "x" })).status).toBe(400);
      expect((await post("approve", id, {})).status).toBe(400);
    }
    expect((await post("approve", "3", "not json")).status).toBe(400);
    expect((await post("approve", "3", [])).status).toBe(400);
    expect(services).not.toHaveBeenCalled();
  });

  it("admins only, at the door and again in each route", async () => {
    for (const path of ["", "/3/approve", "/3/decline"]) {
      const full = `/api/catalog-proxy/clear-requests${path}`;
      for (const role of ["viewer", "operator"] as const) {
        expect(
          evaluateAccess(full, { authenticated: true, role, tenant: null }, path ? "POST" : "GET"),
        ).toBe("forbidden");
      }
      expect(evaluateAccess(full, { authenticated: true, role: "admin", tenant: "acme" })).toBe(
        "forbidden",
      );
      expect(evaluateAccess(full, { authenticated: true, role: "admin", tenant: null })).toBe(
        "allow",
      );
    }
    for (const session of [as("viewer"), as("operator"), null]) {
      authState.session = session;
      expect((await list()).status).toBe(403);
      expect((await post("approve", "3", {})).status).toBe(403);
      expect((await post("decline", "3", { reason: "x" })).status).toBe(403);
    }
    expect(services).not.toHaveBeenCalled();
  });
});
