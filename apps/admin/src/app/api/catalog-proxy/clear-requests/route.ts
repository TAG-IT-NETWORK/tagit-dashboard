import { NextResponse } from "next/server";

import { getActorRole } from "@/lib/actor-role";
import { canPublishCatalog } from "@/lib/catalog/template-logic";
import { templatesUpstream } from "@/lib/server/templates-upstream";

/**
 * GET /api/catalog-proxy/clear-requests            owners' open requests to clear a report
 * GET /api/catalog-proxy/clear-requests?tokenId=47 one item's requests, newest first
 *
 * Admin, like the Resolve page they are shown on. Reads only.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!canPublishCatalog(await getActorRole())) {
    return NextResponse.json({ ok: false, error: "admin role required" }, { status: 403 });
  }
  const tokenId = new URL(req.url).searchParams.get("tokenId");
  if (tokenId !== null && !/^[1-9]\d{0,17}$/.test(tokenId)) {
    return NextResponse.json(
      { ok: false, error: "tokenId must be an item number" },
      { status: 400 },
    );
  }
  const res = await templatesUpstream(
    `/api/v1/admin/clear-requests${tokenId === null ? "" : `?tokenId=${tokenId}`}`,
  );
  return NextResponse.json(res.body, { status: res.status });
}
