import { NextResponse } from "next/server";

import { getActorRole } from "@/lib/actor-role";
import { canPublishCatalog } from "@/lib/catalog/template-logic";
import { templatesUpstream } from "@/lib/server/templates-upstream";

/**
 * POST /api/catalog-proxy/clear-requests/:id/decline { reason }
 *
 * Stores the answer and its reason. Nothing changes for the item, so the key
 * that can move items is not sent.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  if (!canPublishCatalog(await getActorRole())) {
    return NextResponse.json({ ok: false, error: "admin role required" }, { status: 403 });
  }
  const { id } = await props.params;
  if (!/^[1-9]\d{0,17}$/.test(id)) {
    return NextResponse.json({ ok: false, error: "id must be a number" }, { status: 400 });
  }
  const body = (await req.json().catch(() => null)) as { reason?: unknown } | null;
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (reason === "") {
    return NextResponse.json({ ok: false, error: "a reason is required" }, { status: 400 });
  }
  const res = await templatesUpstream(`/api/v1/admin/clear-requests/${id}/decline`, {
    method: "POST",
    body: { reason },
  });
  return NextResponse.json(res.body, { status: res.status });
}
