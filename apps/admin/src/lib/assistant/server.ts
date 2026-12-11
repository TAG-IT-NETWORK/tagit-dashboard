import { cookies } from "next/headers";

import { auth } from "@/auth";
import { ACTING_BRAND_COOKIE, isPlatformAdmin, resolveTenant } from "@/lib/acting-brand";
import { brandUpstream } from "@/lib/brand-proxy";
import { parseProductSummaries } from "@/lib/brand-checklist";
import { parseBrands } from "@/lib/brands";
import { E2E_ACTOR, isE2EAuthBypass } from "@/lib/e2e-auth";
import { isBrandTenant, parseRole, type Role } from "@/lib/rbac";
import { templatesUpstream } from "@/lib/server/templates-upstream";

/**
 * The console's Ask TAG IT, server side (ADMIN-AI-1). SERVER ONLY: it reads
 * the session, the services key (through the two upstream helpers) and the
 * Anthropic settings.
 *
 * ANTHROPIC_API_KEY  turns the assistant on. Without it the button is hidden
 *                    and the route answers 503. A key made for the console,
 *                    with a monthly spend limit, not a copy of another one.
 * ASSISTANT_MODEL    one of MODELS; anything else falls back to the default.
 * ASSISTANT_EFFORT   one of EFFORTS; anything else falls back to the default.
 */

export const MODELS = ["claude-opus-5-5", "claude-sonnet-5-5"] as const;
export type AssistantModel = (typeof MODELS)[number];
export const EFFORTS = ["low", "medium", "high"] as const;
export type AssistantEffort = (typeof EFFORTS)[number];

type Env = Readonly<Record<string, string | undefined>>;

export function assistantEnabled(env: Env = process.env): boolean {
  return typeof env.ANTHROPIC_API_KEY === "string" && env.ANTHROPIC_API_KEY.trim().length > 0;
}

export function assistantModel(env: Env = process.env): AssistantModel {
  const asked = env.ASSISTANT_MODEL?.trim() ?? "";
  return (MODELS as readonly string[]).includes(asked) ? (asked as AssistantModel) : MODELS[0];
}

export function assistantEffort(env: Env = process.env): AssistantEffort {
  const asked = env.ASSISTANT_EFFORT?.trim() ?? "";
  return (EFFORTS as readonly string[]).includes(asked) ? (asked as AssistantEffort) : "medium";
}

/** Who is asking, as the route reads it from the session itself. */
export interface Staff {
  /** Lowercase. Used to count questions; never logged, never sent to the model. */
  email: string;
  role: Role;
  /** May add brands (an admin with no brand of their own). */
  platformAdmin: boolean;
  /** The brand a platform admin is creating for right now, or null. */
  actingBrand: string | null;
}

export type StaffResult =
  | { ok: true; staff: Staff }
  | { ok: false; status: 401 | 403; error: "UNAUTHENTICATED" | "FORBIDDEN" };

/**
 * The signed-in staff member, or why not. Signed out: 401. A brand account
 * (any business id) or a person with no role: 403. The acting brand is read
 * the way every console proxy reads it (lib/acting-brand.ts resolveTenant):
 * it counts for a platform admin only.
 *
 * The test sign-in seam (E2E_AUTH_BYPASS, dead in production builds) acts
 * as the other proxies do: an admin, creating for no brand.
 */
export async function loadStaff(): Promise<StaffResult> {
  if (isE2EAuthBypass()) {
    return {
      ok: true,
      staff: { email: E2E_ACTOR, role: "admin", platformAdmin: true, actingBrand: null },
    };
  }
  const session = await auth().catch(() => null);
  const email = session?.user?.email;
  if (typeof email !== "string" || email.length === 0) {
    return { ok: false, status: 401, error: "UNAUTHENTICATED" };
  }
  if (isBrandTenant(session?.user?.businessId as unknown)) {
    return { ok: false, status: 403, error: "FORBIDDEN" };
  }
  const role = parseRole(session?.user?.role);
  if (role === null) return { ok: false, status: 403, error: "FORBIDDEN" };

  let actingCookie: string | undefined;
  try {
    actingCookie = (await cookies()).get(ACTING_BRAND_COOKIE)?.value;
  } catch {
    // Outside a request scope there is no cookie to read.
  }
  const tenant = resolveTenant({ sessionBusinessId: null, role, actingCookie });
  return {
    ok: true,
    staff: {
      email: email.toLowerCase(),
      role,
      platformAdmin: isPlatformAdmin(role, null),
      actingBrand: tenant.acting ? tenant.tenant : null,
    },
  };
}

/** The two reads the tools may make. Tests pass fakes. */
export interface AssistantReads {
  /** Every brand's ID and name; null when the list could not be read. */
  listBrands(staff: Staff): Promise<Array<{ id: string; name: string }> | null>;
  /** Name and status of the acting brand's products; null when they could not be read. */
  listProducts(staff: Staff): Promise<Array<{ name: string; status: string }> | null>;
}

/**
 * The real reads: GET only, the same calls the Brands and Catalog pages make.
 * Products are read only while creating for a brand (services then scopes
 * them by the X-Business-Id the helper sends), and filtered to that brand
 * again here.
 */
export const serverReads: AssistantReads = {
  async listBrands(staff) {
    if (!staff.platformAdmin) return null;
    const res = await brandUpstream(
      { email: staff.email },
      { method: "GET", path: "/api/v1/admin/businesses" },
    );
    if (res.status !== 200 || res.body.ok !== true) return null;
    return parseBrands(res.body.businesses).map(({ id, name }) => ({ id, name }));
  },
  async listProducts(staff) {
    if (staff.actingBrand === null) return null;
    const res = await templatesUpstream("/api/v1/admin/templates");
    if (res.status !== 200) return null;
    const rows = parseProductSummaries(res.body);
    if (rows === null) return null;
    return rows
      .filter((row) => row.businessId === staff.actingBrand)
      .map(({ name, status }) => ({ name, status }));
  },
};
