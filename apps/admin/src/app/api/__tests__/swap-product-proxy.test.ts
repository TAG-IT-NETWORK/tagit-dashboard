// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ACTING_BRAND_COOKIE } from "@/lib/acting-brand";

/** /api/catalog-proxy/swap-product: admins only, keys stay here, four fields and no more. */

const authState: { session: unknown } = { session: null };
vi.mock("@/auth", () => ({ auth: vi.fn(async () => authState.session) }));
const cookieState: { actingBrand?: string } = {};
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === ACTING_BRAND_COOKIE && cookieState.actingBrand
        ? { value: cookieState.actingBrand }
        : undefined,
  })),
}));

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
  cookieState.actingBrand = undefined;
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

  // Which item and product a brand may touch is decided by the server, from
  // this header. So the header must always be there, and never from the request.
  const sentFor = () =>
    (services.mock.calls[0]![1].headers as Record<string, string>)["x-business-id"];

  it("marks a brand's admin with their own brand, whatever the request or cookie says", async () => {
    authState.session = {
      user: { email: "boss@brand.example", role: "admin", businessId: "biz-a" },
    };
    cookieState.actingBrand = "biz-b";
    expect((await post({ ...good, businessId: "biz-b" })).status).toBe(200);
    expect(sentFor()).toBe("biz-a");
    expect(JSON.parse(String(services.mock.calls[0]![1].body))).not.toHaveProperty("businessId");
  });

  it("marks a platform admin with the brand they act for, and with none otherwise", async () => {
    await post(good);
    expect(sentFor()).toBeUndefined();
    services.mockClear();
    cookieState.actingBrand = "biz-b";
    await post(good);
    expect(sentFor()).toBe("biz-b");
  });

  it("passes on the refusal for another brand's item or product, and nothing more", async () => {
    authState.session = {
      user: { email: "boss@brand.example", role: "admin", businessId: "biz-a" },
    };
    const refusals = [
      { status: 404, body: { error: "NOT_FOUND", message: "item not found: 28" } },
      { status: 404, body: { error: "NOT_FOUND", message: "template not found: tpl_1" } },
      {
        status: 409,
        body: {
          error: "BRAND_MISMATCH",
          message: "This product belongs to another brand than the item.",
        },
      },
    ];
    for (const { status, body } of refusals) {
      services.mockClear();
      services.mockResolvedValueOnce(Response.json(body, { status }));
      const res = await post(good);
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual(body);
      expect(sentFor()).toBe("biz-a");
      expect(services).toHaveBeenCalledTimes(1);
    }
  });
});
