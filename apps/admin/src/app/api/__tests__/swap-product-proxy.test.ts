// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** /api/catalog-proxy/swap-product: admins only, keys stay here, four fields and no more. */

const authState: { session: unknown } = { session: null };
vi.mock("@/auth", () => ({ auth: vi.fn(async () => authState.session) }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }));

const as = (role: string) => ({ user: { email: "ana@example.com", role, businessId: null } });
const services = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json({ ok: true, live: true }),
);
const good = { tokenId: "28", templateId: "tpl_1", reason: " reuse a chip " };
const post = async (body: unknown) =>
  (await import("../catalog-proxy/swap-product/route")).POST(
    new Request("http://admin.local/x", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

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

describe("/api/catalog-proxy/swap-product", () => {
  it("sends the item, the product, the reason and the person", async () => {
    expect((await post({ ...good, ownerAck: true, owner: "0xabc", tagHash: "0x1" })).status).toBe(
      200,
    );
    const [url, init] = services.mock.calls[0]!;
    expect(new URL(url).pathname).toBe("/api/v1/admin/catalog/swap-product");
    expect(JSON.parse(String(init.body))).toEqual({
      tokenId: "28",
      templateId: "tpl_1",
      reason: "reuse a chip",
      ownerAck: true,
    });
    expect(init.headers).toMatchObject({
      "x-relayer-key": "relayer-key",
      "x-actor": "ana@example.com",
    });
  });

  it("sends the owner tick only when it is really ticked", async () => {
    await post({ ...good, ownerAck: "yes" });
    expect(JSON.parse(String(services.mock.calls[0]![1].body))).not.toHaveProperty("ownerAck");
  });

  it("does not call a swap failed when the server did not answer", async () => {
    services.mockRejectedValueOnce(new Error("This operation was aborted"));
    const res = await post(good);
    expect(res.status).toBe(502);
    expect((await res.json()).message).toMatch(/Refresh the page/);
    services.mockResolvedValueOnce(
      Response.json(
        { error: "CHAIN_READ_FAILED", message: "Could not read this item." },
        { status: 502 },
      ),
    );
    expect((await (await post(good)).json()).message).toBe("Could not read this item.");
  });

  it("refuses everyone who is not an admin, and bad input, without calling the server", async () => {
    for (const session of [as("viewer"), as("operator"), null]) {
      authState.session = session;
      expect((await post(good)).status).toBe(403);
    }
    authState.session = as("admin");
    for (const bad of [
      "{",
      "null",
      { ...good, tokenId: 28 },
      { ...good, templateId: "x" },
      { ...good, reason: " " },
    ]) {
      expect((await post(bad)).status).toBe(400);
    }
    expect(services).not.toHaveBeenCalled();
  });
});
