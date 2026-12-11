import type { Metadata } from "next";
import { getSessionTenant, getTenantContext } from "@/lib/actor";
import { getActorRole } from "@/lib/actor-role";
import { assistantEnabled } from "@/lib/assistant/server";
import { Inter } from "next/font/google";
import { ThemeScript } from "@tagit/ui/theme-script";
import { ClientShell } from "./client-shell";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "TAG IT Admin",
  description: "Internal dashboard for TAG IT Network",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Tenant-scoped (brand) sessions get the operations menu only; see Sidebar.
  // The menu follows who the user IS, never the brand a platform admin is
  // creating for (TAP-T16): that one is shown as a banner instead.
  const tenant = await getSessionTenant();
  const context = await getTenantContext();
  const actingBrand = context.acting ? context.tenant : null;
  // Ask TAG IT (ADMIN-AI-1): staff with a role, when its key is set.
  const assistant = tenant === null && (await getActorRole()) !== null && assistantEnabled();
  return (
    // The theme class is set by ThemeScript before paint (ADMIN-UX-2), so the
    // server and the first client render differ on <html> by design.
    <html lang="en" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className={inter.className}>
        <ClientShell tenant={tenant} actingBrand={actingBrand} assistant={assistant}>
          {children}
        </ClientShell>
      </body>
    </html>
  );
}
