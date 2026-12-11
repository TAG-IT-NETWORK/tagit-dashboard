"use client";

import { usePathname } from "next/navigation";
import { Badge, Button, ConnectButton } from "@tagit/ui";
import { useCurrentUser } from "@tagit/auth";
import { Menu, Sparkles } from "lucide-react";
import { ChainSelector } from "./chain-selector";
import { navItemFor } from "./sidebar";

interface HeaderProps {
  /** Called when the hamburger button is pressed (mobile only). */
  onMenuClick?: () => void;
  /** Opens Ask TAG IT (ADMIN-AI-1). No button when it is not switched on. */
  onAskClick?: () => void;
}

/**
 * Top bar in pro's style (ADMIN-UX-2): the page's name on the left, the
 * network and the wallet on the right. On a phone only the menu button, the
 * page name and the wallet stay, so the bar never runs wider than the screen.
 */
export function Header({ onMenuClick, onAskClick }: HeaderProps) {
  const { badges, isConnected, isLoading } = useCurrentUser();
  const pathname = usePathname() ?? "";
  const title = navItemFor(pathname)?.name ?? "Staff console";

  return (
    <header className="sticky top-0 z-20 flex h-16 flex-shrink-0 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur md:px-6 lg:px-8">
      {/* Hamburger — visible only below md breakpoint */}
      <button
        onClick={onMenuClick}
        className="-ml-1 rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:hidden"
        aria-label="Open menu"
      >
        <Menu className="h-5 w-5" />
      </button>
      <p className="min-w-0 flex-1 truncate font-semibold tracking-tight" data-page-title>
        {title}
      </p>

      {onAskClick && (
        <Button variant="outline" size="sm" onClick={onAskClick} data-ask-button>
          <Sparkles className="h-4 w-4 sm:mr-1.5" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Ask TAG IT</span>
        </Button>
      )}

      <div className="hidden sm:block">
        <ChainSelector />
      </div>

      {/* Badge Display */}
      {isConnected && !isLoading && badges.length > 0 && (
        <div className="hidden items-center gap-2 lg:flex">
          {badges.map((badge) => (
            <Badge key={badge.id} variant="secondary" className="text-xs">
              {badge.name}
            </Badge>
          ))}
        </div>
      )}

      {/* Wallet Connect */}
      <div className="shrink-0">
        <ConnectButton />
      </div>
    </header>
  );
}
