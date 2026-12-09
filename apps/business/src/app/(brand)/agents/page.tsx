import type { Metadata } from "next";
import {
  BookOpen,
  Boxes,
  MessageCircle,
  Recycle,
  RotateCcw,
  ShieldCheck,
  Truck,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { PageHeader, Pill, PreviewNote } from "@/components/ui-kit";

export const metadata: Metadata = { title: "AI agents · TAG IT Business" };

interface Agent {
  name: string;
  icon: LucideIcon;
  does: string;
  uses: string[];
  ask: string;
}

/**
 * Where the brand app is going: helpers that work on each item's own record.
 * PREVIEW ONLY. None of these runs for a brand today; the page says so, and
 * each card offers an email to join a pilot, nothing more.
 */
const AGENTS: Agent[] = [
  {
    name: "Returns agent",
    icon: RotateCcw,
    does: "Starts a return from the item's own page and hands your returns team the item, the order and the purchase date, already filled in.",
    uses: ["Item record", "Order link", "Your return policy"],
    ask: "Which returns came in this week, and why?",
  },
  {
    name: "Warranty agent",
    icon: ShieldCheck,
    does: "Checks an item against your warranty policy and opens a claim with the item already identified, so nobody hunts for a receipt.",
    uses: ["Item record", "Purchase date", "Your warranty policy"],
    ask: "Is item 69 still under warranty?",
  },
  {
    name: "Repair booking agent",
    icon: Wrench,
    does: "Books a repair with your service partner from the item's page and keeps the owner posted until it is back.",
    uses: ["Item record", "Repair history", "Service partners"],
    ask: "How many repairs are open, and which are late?",
  },
  {
    name: "Logistics agent",
    icon: Truck,
    does: "Follows each item from your warehouse to the customer's door and flags parcels that are late or lost.",
    uses: ["Order link", "Carrier tracking", "Item record"],
    ask: "Which orders shipped yesterday are not delivered yet?",
  },
  {
    name: "Resale agent",
    icon: Recycle,
    does: "Lets an owner offer their item for resale from the same page, on your terms, with the item's history attached.",
    uses: ["Item record", "Ownership history", "Your resale rules"],
    ask: "How many of our items were resold this month?",
  },
  {
    name: "Customer care agent",
    icon: MessageCircle,
    does: "Answers owners' questions about care, sizing and parts, using only the product facts you wrote.",
    uses: ["Product facts", "Care guide", "Your help pages"],
    ask: "What do owners ask about most?",
  },
  {
    name: "Product passport agent",
    icon: BookOpen,
    does: "Keeps each item's product facts, materials and care instructions complete and current, ready for digital product passport rules.",
    uses: ["Product facts", "Materials", "Origin"],
    ask: "Which products are missing materials or origin?",
  },
  {
    name: "Stock agent",
    icon: Boxes,
    does: "Spots items that sit too long and suggests which to put on sale, and at what price, for you to approve.",
    uses: ["Items", "Sales", "Taps"],
    ask: "Which items have not sold in 60 days?",
  },
];

export default function AgentsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="AI agents"
        description="Helpers that work on each item's own record, so your team spends less time on returns, warranty, repairs and delivery."
      />
      <PreviewNote>
        These agents are where TAG IT is going. They are not active for your brand yet. Join a pilot
        to shape the first ones.
      </PreviewNote>
      <ul className="grid gap-4 md:grid-cols-2">
        {AGENTS.map((agent) => {
          const Icon = agent.icon;
          return (
            <li
              key={agent.name}
              className="flex flex-col gap-4 rounded-2xl border bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
                    <Icon aria-hidden className="h-5 w-5" />
                  </span>
                  <h2 className="font-semibold">{agent.name}</h2>
                </span>
                <Pill tone="blue">Preview</Pill>
              </div>
              <p className="text-sm leading-relaxed text-foreground/80">{agent.does}</p>
              <div className="flex flex-wrap gap-1.5">
                {agent.uses.map((use) => (
                  <span
                    key={use}
                    className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                  >
                    {use}
                  </span>
                ))}
              </div>
              <p className="rounded-xl bg-sidebar p-3 text-sm italic text-muted-foreground">
                “{agent.ask}”
              </p>
              <a
                href={`mailto:info@tagit.network?subject=${encodeURIComponent(`Pilot: ${agent.name}`)}`}
                className="mt-auto inline-flex h-9 w-fit items-center rounded-lg border bg-white px-3 text-sm font-medium hover:bg-muted"
              >
                Join the pilot
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
