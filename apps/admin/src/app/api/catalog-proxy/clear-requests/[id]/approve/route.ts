import { NextResponse } from "next/server";

import { getActorRole } from "@/lib/actor-role";
import { canPublishCatalog } from "@/lib/catalog/template-logic";
import { templatesUpstream } from "@/lib/server/templates-upstream";

/**
 * POST /api/catalog-proxy/clear-requests/:id/approve { customerConfirmed?, note? }
 *
 * One approval of the existing two; services runs the resolve. The relayer
 * key stays on this server. ONLY the two fields above are passed on: the item
 * goes back to who holds it now, and there is no way to name anybody else
 * from here (SEC-RESET-002 section 11, flow B). A new owner in the request is
 * refused, not dropped, so that nobody believes it was used.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FIELDS = new Set(["customerConfirmed", "note"]);

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  if (!canPublishCatalog(await getActorRole())) {
    return NextResponse.json({ ok: false, error: "admin role required" }, { status: 403 });
  }
  const { id } = await props.params;
  if (!/^[1-9]\d{0,17}$/.test(id)) {
    return NextResponse.json({ ok: false, error: "id must be a number" }, { status: 400 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "invalid JSON body" }, { status: 400 });
  }
  if (Object.keys(body).some((key) => !FIELDS.has(key))) {
    return NextResponse.json(
      { ok: false, error: "only customerConfirmed and note can be sent" },
      { status: 400 },
    );
  }
  const note = typeof body.note === "string" ? body.note.trim() : "";
  const res = await templatesUpstream(`/api/v1/admin/clear-requests/${id}/approve`, {
    method: "POST",
    // Only a true that was really sent counts as "I asked the customer".
    body: { customerConfirmed: body.customerConfirmed === true, ...(note ? { note } : {}) },
    relayer: true,
  });
  return NextResponse.json(res.body, { status: res.status });
}
