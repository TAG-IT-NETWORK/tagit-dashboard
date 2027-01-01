import { NextResponse } from "next/server";

import { getActorRole } from "@/lib/actor-role";
import { TEMPLATE_ID_RE, canPublishCatalog } from "@/lib/catalog/template-logic";
import { templatesUpstream } from "@/lib/server/templates-upstream";

/**
 * POST /api/catalog-proxy/swap-product — give one item whose chip is already
 * linked another product (test network). Admin role. Pass-through to
 * /api/v1/admin/catalog/swap-product, relayer tier upstream; the keys stay on
 * the server. Every rule about which item may be swapped is upstream.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOKEN_ID_RE = /^\d{1,30}$/;
const bad = (error: string) => NextResponse.json({ ok: false, error }, { status: 400 });

export async function POST(req: Request) {
  if (!canPublishCatalog(await getActorRole())) {
    return NextResponse.json({ ok: false, error: "admin role required" }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body !== "object" || body === null) return bad("invalid JSON body");
  const { tokenId, templateId, reason, ownerAck } = body;
  if (typeof tokenId !== "string" || !TOKEN_ID_RE.test(tokenId)) {
    return bad("tokenId must be a numeric string");
  }
  if (typeof templateId !== "string" || !TEMPLATE_ID_RE.test(templateId)) {
    return bad("choose a product");
  }
  if (typeof reason !== "string" || reason.trim() === "") return bad("reason is required");
  const res = await templatesUpstream("/api/v1/admin/catalog/swap-product", {
    method: "POST",
    body: {
      tokenId,
      templateId,
      reason: reason.trim(),
      ...(ownerAck === true ? { ownerAck: true } : {}),
    },
    relayer: true,
  });
  // A 502 without a sentence is our own call that timed out or never got
  // through: the swap may still have happened, so do not call it failed.
  if (res.status === 502 && typeof res.body.message !== "string") {
    return NextResponse.json(
      {
        ok: false,
        error: "NO_ANSWER",
        message:
          "No answer from the server in time. Refresh the page to see whether the swap went through.",
      },
      { status: 502 },
    );
  }
  return NextResponse.json(res.body, { status: res.status });
}
