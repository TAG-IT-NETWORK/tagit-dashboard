"use client";

import { type ReactNode, useCallback, useState } from "react";
import { useAccount } from "wagmi";
import { Sidebar } from "./sidebar";
import { Header } from "./header";
import { ActingBrandBanner } from "./acting-brand-banner";
import { AssistantPanel } from "./assistant/assistant-panel";
import { Button } from "@tagit/ui";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { Wallet, Loader2 } from "lucide-react";

interface AdminShellProps {
  children: ReactNode;
  /** Tenant id of a business-scoped session (trims the menu); null for platform users. */
  tenant?: string | null;
  /** The brand a platform admin is creating for, if any (TAP-T16). */
  actingBrand?: string | null;
  /** Whether Ask TAG IT is switched on (ADMIN-AI-1): a button in the top bar opens it. */
  assistant?: boolean;
}

export function AdminShell({
  children,
  tenant = null,
  actingBrand = null,
  assistant = false,
}: AdminShellProps) {
  const { isConnected, isConnecting } = useAccount();
  const { openConnectModal } = useConnectModal();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const closeAsk = useCallback(() => setAskOpen(false), []);

  // E2E bypass: render content without a connected wallet so Playwright can
  // exercise the pages. Enabled only when NEXT_PUBLIC_E2E=true (set by the test
  // webServer); never set in production.
  const e2eBypass = process.env.NEXT_PUBLIC_E2E === "true";

  return (
    // Pro's frame (ADMIN-UX-2): a grey sidebar beside the page; the page scrolls
    // under a sticky top bar.
    <div className="flex h-screen bg-sidebar">
      <Sidebar tenant={tenant} mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-background">
        <Header
          onMenuClick={() => setMobileOpen(true)}
          onAskClick={assistant ? () => setAskOpen(true) : undefined}
        />
        {actingBrand && <ActingBrandBanner brandId={actingBrand} />}
        <main className="flex-1">
          <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-6 md:py-8 lg:px-8">
            {isConnecting ? (
              <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                <p className="text-muted-foreground">Connecting wallet...</p>
              </div>
            ) : !isConnected && !e2eBypass ? (
              <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
                <Wallet className="h-12 w-12 text-muted-foreground" />
                <h2 className="text-xl font-semibold">Connect Wallet</h2>
                <p className="text-muted-foreground text-center max-w-md">
                  Connect your wallet to access the TAG IT Admin Console. You need a KYC identity
                  badge to perform privileged operations.
                </p>
                <Button onClick={openConnectModal}>
                  <Wallet className="h-4 w-4 mr-2" />
                  Connect Wallet
                </Button>
              </div>
            ) : (
              children
            )}
          </div>
        </main>
      </div>
      {assistant && <AssistantPanel open={askOpen} onClose={closeAsk} />}
    </div>
  );
}
