"use client";

import { type ReactNode } from "react";
import { AppProviders } from "./providers";
import { AdminShell } from "@/components/admin-shell";
import { Toaster } from "@tagit/ui";

export function ClientShellContent({
  children,
  tenant = null,
  actingBrand = null,
  assistant = false,
}: {
  children: ReactNode;
  tenant?: string | null;
  actingBrand?: string | null;
  assistant?: boolean;
}) {
  return (
    <AppProviders>
      <Toaster>
        <AdminShell tenant={tenant} actingBrand={actingBrand} assistant={assistant}>
          {children}
        </AdminShell>
      </Toaster>
    </AppProviders>
  );
}
