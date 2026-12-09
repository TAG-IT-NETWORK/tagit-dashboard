import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ConfirmSwitch } from "@/components/confirm-switch";
import { PageHeader, Panel, Pill } from "@/components/ui-kit";
import { SIGN_IN_PATH } from "@/lib/access";
import { assistantConfirmEnabled, assistantEnabled } from "@/lib/assistant/config";
import { confirmPreferred } from "@/lib/assistant/preference";
import { loadBrand } from "@/lib/brand-request";
import { brandInitials, roleWords } from "@/lib/brand-view";

export const metadata: Metadata = { title: "Settings · TAG IT Business" };

const NOTIFICATIONS = [
  { title: "Weekly summary", text: "Taps, sales and new owners, every Monday." },
  { title: "Each sale", text: "An email when one of your items is bought." },
  { title: "Reported items", text: "An email when an item is reported lost or stolen." },
];

/** A switch drawn off and not clickable: these settings are a preview. */
function OffSwitch({ label }: { label: string }) {
  return (
    <span
      role="switch"
      aria-checked="false"
      aria-disabled="true"
      aria-label={label}
      className="relative inline-flex h-5 w-9 shrink-0 cursor-not-allowed items-center rounded-full bg-muted ring-1 ring-inset ring-border"
    >
      <span className="ml-0.5 h-4 w-4 rounded-full bg-white shadow" />
    </span>
  );
}

/**
 * The brand's settings. Read-only today: the brand's name, logo and store
 * links are changed by TAG IT staff (a brand cannot point its own customers
 * somewhere else), and the preview sections say they are not active yet.
 */
export default async function SettingsPage() {
  const brand = await loadBrand();
  if (brand === null) redirect(SIGN_IN_PATH);
  const { session, profile } = brand;
  const manager = session.role === "admin";
  const assistantOn = assistantEnabled();
  const confirmAvailable = assistantOn && assistantConfirmEnabled();
  const confirmOn = confirmAvailable && manager && (await confirmPreferred());

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Your brand, your account and how TAG IT works for you."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Brand profile" description="Shown in this app and on your items' pages.">
          <div className="flex items-center gap-4">
            {profile.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.logoUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-xl bg-white object-contain ring-1 ring-border"
              />
            ) : (
              <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary text-lg font-semibold text-primary-foreground">
                {brandInitials(profile.name)}
              </span>
            )}
            <dl className="min-w-0 text-sm">
              <dt className="sr-only">Brand name</dt>
              <dd className="truncate text-base font-semibold">{profile.name}</dd>
              <dt className="sr-only">Workspace</dt>
              <dd className="text-muted-foreground">Workspace: {session.brandId}</dd>
            </dl>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            To change your brand name or logo, ask your TAG IT contact.
          </p>
        </Panel>

        <Panel title="Your account">
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Signed in as</dt>
              <dd className="truncate font-medium">{session.email}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Role</dt>
              <dd className="font-medium">{roleWords(session.role)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Sign-in</dt>
              <dd className="font-medium">Google</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">
            {manager ? (
              <>
                Add or remove people on the{" "}
                <Link href="/team" className="font-medium text-brand hover:underline">
                  Team
                </Link>{" "}
                page.
              </>
            ) : (
              "A Manager of your brand adds and removes people."
            )}
          </p>
        </Panel>

        <Panel
          title="Item pages and store links"
          description="Where owners go when they tap one of your items."
        >
          <p className="text-sm text-foreground/80">
            Each item&apos;s page offers return, warranty, repair and shop-again buttons that open
            your own site. Your TAG IT contact sets up and checks these links with you, so nobody
            can send your customers anywhere else.
          </p>
        </Panel>

        {assistantOn ? (
          <Panel title="Ask TAG IT" description="The assistant in the top bar.">
            <div className="flex items-start justify-between gap-4">
              <span className="min-w-0">
                <span className="block text-sm font-medium">Confirm changes from the chat</span>
                <span className="block text-xs text-muted-foreground">
                  When on, a change Ask TAG IT drafts (putting an item on sale, a new price, taking
                  it off sale) shows a Confirm button. When off, the draft links to the Items page.
                  The assistant never makes a change by itself.
                </span>
              </span>
              {confirmAvailable && manager ? (
                <ConfirmSwitch on={confirmOn} />
              ) : (
                <OffSwitch label="Confirm changes from the chat" />
              )}
            </div>
            <p className="mt-4 text-xs text-muted-foreground">
              {!confirmAvailable
                ? "Not available yet. Your TAG IT contact can turn it on."
                : manager
                  ? "This setting is yours, on this browser."
                  : "Only a Manager of your brand can confirm changes."}
            </p>
          </Panel>
        ) : null}

        <Panel title="Notifications" action={<Pill tone="blue">Preview</Pill>}>
          <ul className="space-y-3">
            {NOTIFICATIONS.map((n) => (
              <li key={n.title} className="flex items-center justify-between gap-4">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{n.title}</span>
                  <span className="block text-xs text-muted-foreground">{n.text}</span>
                </span>
                <OffSwitch label={n.title} />
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-muted-foreground">Coming soon.</p>
        </Panel>

        <Panel title="Connect your systems" action={<Pill tone="blue">Preview</Pill>}>
          <p className="text-sm text-foreground/80">
            Keys for your own systems to read your items, sales and taps, and to be told the moment
            something changes.
          </p>
          <p className="mt-3 text-xs text-muted-foreground">Coming soon.</p>
        </Panel>

        <Panel title="Plan" action={<Pill tone="blue">Preview</Pill>}>
          <p className="text-sm text-foreground/80">
            You are on a pilot. Plans and invoices will show here.
          </p>
        </Panel>
      </div>
    </div>
  );
}
