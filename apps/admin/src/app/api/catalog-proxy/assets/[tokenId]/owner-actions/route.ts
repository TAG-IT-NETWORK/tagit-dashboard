import { NextResponse } from "next/server";

import { templatesUpstream } from "@/lib/server/templates-upstream";

/**
 * GET /api/catalog-proxy/assets/:tokenId/owner-actions — owner-initiated
 * lifecycle moves triggered from the TAG IT mobile app (flag, list, delist,
 * recycle, cancel-recycle), newest first, with the owner's own words. Mirrors
 * GET {SERVICES_URL}/api/v1/admin/items/:tokenId/owner-actions, the staff
 * route: it needs the server's key, and a brand user gets a 404 for an item
 * that is not their brand's. The public route of the same name leaves the
 * words out, so never fall back to it here: a missing reason would look like
 * "the owner gave none". Read-only — no RBAC escalation needed (stays
 * viewer-level, unlisted, like its GET siblings).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, props: { params: Promise<{ tokenId: string }> }) {
  const params = await props.params;
  if (!/^\d+$/.test(params.tokenId)) {
    return NextResponse.json({ ok: false, error: "tokenId must be numeric" }, { status: 400 });
  }
  const res = await templatesUpstream(`/api/v1/admin/items/${params.tokenId}/owner-actions`, {
    method: "GET",
  });
  return NextResponse.json(res.body, { status: res.status });
}
