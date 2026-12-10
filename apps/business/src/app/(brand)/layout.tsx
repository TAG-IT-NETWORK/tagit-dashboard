import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { SIGN_IN_PATH } from "@/lib/access";
import { assistantConfirmEnabled, assistantEnabled, confirmAllowed } from "@/lib/assistant/config";
import { confirmPreferred } from "@/lib/assistant/preference";
import { loadBrand } from "@/lib/brand-request";
import { brandInitials, roleWords } from "@/lib/brand-view";

export const dynamic = "force-dynamic";

/**
 * The frame around every brand page (TAP-T17). It reads the session again on
 * the server: if the middleware were ever skipped, nothing here renders
 * without a brand session.
 */
export default async function BrandLayout({ children }: { children: ReactNode }) {
  const brand = await loadBrand();
  if (brand === null) redirect(SIGN_IN_PATH);
  const { session, profile } = brand;

  return (
    <AppShell
      brand={{
        name: profile.name,
        initials: brandInitials(profile.name),
        logoUrl: profile.logoUrl,
        email: session.email,
        roleWords: roleWords(session.role),
        manager: session.role === "admin",
      }}
      assistant={
        assistantEnabled()
          ? {
              available: assistantConfirmEnabled(),
              confirm: confirmAllowed({
                available: assistantConfirmEnabled(),
                role: session.role,
                preferred: await confirmPreferred(),
              }),
            }
          : null
      }
    >
      {children}
    </AppShell>
  );
}
