import type { Metadata } from "next";

import { PageHeader, Pill } from "@/components/ui-kit";

export const metadata: Metadata = { title: "Integrations · TAG IT Business" };

type Status = "available" | "pilot" | "soon";

interface Integration {
  name: string;
  what: string;
  status: Status;
}

const STATUS: Record<Status, { words: string; tone: "green" | "blue" | "gray" }> = {
  available: { words: "Available", tone: "green" },
  pilot: { words: "In pilot", tone: "blue" },
  soon: { words: "Coming soon", tone: "gray" },
};

/**
 * What TAG IT connects to. The statuses say what exists, never more: card
 * payments and the item page links are live; the store connection runs on a
 * development store only; everything else is coming. Names only, no logos.
 */
const GROUPS: Array<{ title: string; description: string; items: Integration[] }> = [
  {
    title: "Your store",
    description: "Tie each item to the order it was sold in.",
    items: [
      {
        name: "Shopify",
        what: "Order lines come in from your store; at packing, each item is tied to its order.",
        status: "pilot",
      },
      { name: "WooCommerce", what: "The same order link for WooCommerce stores.", status: "soon" },
      { name: "BigCommerce", what: "The same order link for BigCommerce stores.", status: "soon" },
      {
        name: "Any other store",
        what: "Send orders from any system through the TAG IT connection.",
        status: "soon",
      },
    ],
  },
  {
    title: "After the sale",
    description: "Where owners land when they tap an item.",
    items: [
      {
        name: "Your own site",
        what: "Return, warranty, repair and shop-again buttons send owners to your own pages.",
        status: "available",
      },
      {
        name: "Card payments",
        what: "Shoppers buy an item on sale straight from its page.",
        status: "available",
      },
      {
        name: "Gorgias",
        what: "Open a support ticket with the item already attached.",
        status: "soon",
      },
      {
        name: "Zendesk",
        what: "Open a support ticket with the item already attached.",
        status: "soon",
      },
    ],
  },
  {
    title: "Marketing and team",
    description: "Use what taps tell you.",
    items: [
      {
        name: "Klaviyo",
        what: "Reach owners who tapped and chose to hear from you.",
        status: "soon",
      },
      { name: "Google Analytics", what: "See taps next to your site's traffic.", status: "soon" },
      { name: "Slack", what: "A message to your team for each sale or report.", status: "soon" },
      { name: "Email alerts", what: "A daily or weekly summary by email.", status: "soon" },
    ],
  },
];

function Initials({ name }: { name: string }) {
  const letters = name
    .split(/\s+/)
    .map((word) => word[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      aria-hidden
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-sm font-semibold text-foreground/70"
    >
      {letters}
    </span>
  );
}

export default function IntegrationsPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Integrations"
        description="Connect TAG IT to the tools you already use. Ask your TAG IT contact to turn one on."
      />
      {GROUPS.map((group) => (
        <section key={group.title} className="space-y-3">
          <div>
            <h2 className="font-semibold">{group.title}</h2>
            <p className="text-sm text-muted-foreground">{group.description}</p>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2">
            {group.items.map((item) => (
              <li
                key={item.name}
                className="flex items-start gap-4 rounded-2xl border bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
              >
                <Initials name={item.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-medium">{item.name}</h3>
                    <Pill tone={STATUS[item.status].tone}>{STATUS[item.status].words}</Pill>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{item.what}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
