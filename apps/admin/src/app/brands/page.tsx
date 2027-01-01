"use client";

export const dynamic = "force-dynamic";

import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@tagit/ui";
import { Building2, Loader2, Plus, RefreshCw } from "lucide-react";

import { BrandChecklist } from "@/components/brand-checklist";
import { BrandLogoField } from "@/components/brand-logo-field";
import {
  brandChecklist,
  type CheckRow,
  countTeamByBrand,
  parseProductSummaries,
  type ProductSummary,
} from "@/lib/brand-checklist";
import {
  type Brand,
  BRAND_LINKS,
  brandError,
  type BrandLinkField,
  cardSwitch,
  describeAssign,
  domainListProblem,
  isValidBrandId,
  isWalletOrEmpty,
  linkProblem,
  parseAssignOutcome,
  parseBrands,
  parseDomainList,
  suggestBrandId,
  type UnassignedTemplate,
} from "@/lib/brands";
import { useDraftFor } from "@/lib/assistant/fill";

/**
 * /brands — brand records and "create for a brand" (TAP-T16, platform admins
 * only: the middleware and every /api/brand-proxy route check it).
 *
 * Three things happen here:
 *  1. A brand gets a record: name, logo, the wallet its sales are paid to and
 *     the wallet its new items go to.
 *  2. "Create for this brand": from then on the catalog, batches and binding
 *     station work as that brand, and what is made carries it. The banner at
 *     the top of every page says so until it is stopped.
 *  3. Products that were made with no brand can be given to one. A product
 *     that already has a brand is never moved.
 *  4. Card payments (test mode) are switched on or off for a brand. While
 *     on, every item the brand itself has on sale offers Card. tagit-services
 *     decides what that covers and refuses the change from anyone but a
 *     platform admin.
 *
 * The services key never reaches the browser; this page talks only to
 * /api/brand-proxy.
 */

interface Envelope {
  ok?: boolean;
  error?: unknown;
  code?: unknown;
  businesses?: unknown;
  templates?: unknown;
  acting?: unknown;
}

/**
 * One request to this app's brand routes. Never rejects: a request that could
 * not be made at all (offline, aborted) comes back as status 0, so every
 * caller handles it the way it handles a refusal and no button is left busy.
 */
async function call(path: string, init?: RequestInit): Promise<{ status: number; body: Envelope }> {
  try {
    const res = await fetch(path, { cache: "no-store", ...init });
    const body = ((await res.json().catch(() => null)) ?? {}) as Envelope;
    return { status: res.status, body };
  } catch {
    return { status: 0, body: {} };
  }
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const FIELD = "space-y-1.5";

/** What one save of a brand sends: text fields, and the domain list. */
type BrandPatch = Record<string, string | string[] | null>;

export default function BrandsPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  // null: the list could not be loaded. That is not the same as "none".
  const [unassigned, setUnassigned] = useState<UnassignedTemplate[] | null>([]);
  const [acting, setActing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // For the set-up checklists (ADMIN-UX-1). null: could not be read.
  const [teamCounts, setTeamCounts] = useState<Map<string, number> | null>(null);
  const [products, setProducts] = useState<ProductSummary[] | null>(null);
  // A brand just added: its card is brought into view once the list has it.
  const [justAdded, setJustAdded] = useState<string | null>(null);

  // New brand
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [idTouched, setIdTouched] = useState(false);

  // Ask TAG IT (ADMIN-AI-1): a brand draft fills these two fields and nothing
  // else. Staff check them and press Add, which sends what it always sends.
  useDraftFor("brand", (draft) => {
    setName(draft.name);
    setId(draft.id);
    setIdTouched(true);
    setError(null);
    setNotice([
      `Filled from Ask TAG IT: ${draft.name}, with the brand ID ${draft.id}. Check both, then press Add. The ID can never be changed.`,
    ]);
    document.getElementById("brand-name")?.focus();
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, free, who, team, catalog] = await Promise.all([
        call("/api/brand-proxy"),
        call("/api/brand-proxy/unassigned"),
        call("/api/brand-proxy/acting"),
        call("/api/team-proxy"),
        call("/api/catalog-proxy/templates"),
      ]);
      setTeamCounts(team.status === 200 ? countTeamByBrand(team.body) : null);
      setProducts(catalog.status === 200 ? parseProductSummaries(catalog.body) : null);
      if (list.status !== 200 || list.body.ok !== true) {
        setError(brandError(list.body.error, list.status));
        setBrands([]);
      } else {
        setBrands(parseBrands(list.body.businesses));
      }
      setUnassigned(
        free.status === 200 && free.body.ok === true && Array.isArray(free.body.templates)
          ? (free.body.templates as UnassignedTemplate[])
          : null,
      );
      setActing(typeof who.body.acting === "string" ? who.body.acting : null);
    } catch {
      setError(brandError(undefined, 0));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // After "Add", open the new brand's card at its checklist (ADMIN-UX-1).
  useEffect(() => {
    if (justAdded === null || !brands.some((b) => b.id === justAdded)) return;
    Array.from(document.querySelectorAll("[data-brand]"))
      .find((el) => el.getAttribute("data-brand") === justAdded)
      ?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    setJustAdded(null);
  }, [brands, justAdded]);

  const newId = idTouched ? id : suggestBrandId(name);
  const canCreate = name.trim().length > 0 && isValidBrandId(newId) && busy === null;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy("create");
    setError(null);
    setNotice(null);
    const res = await call("/api/brand-proxy", json("POST", { id: newId, name: name.trim() }));
    if (res.status !== 201 || res.body.ok !== true) {
      setError(brandError(res.body.error, res.status));
    } else {
      setName("");
      setId("");
      setIdTouched(false);
      setNotice([`${name.trim()} was added. Its set-up checklist is on its card below.`]);
      setJustAdded(newId);
      await load();
    }
    setBusy(null);
  }

  async function save(brand: Brand, patch: BrandPatch) {
    setBusy(`save:${brand.id}`);
    setError(null);
    setNotice(null);
    const res = await call(`/api/brand-proxy/${encodeURIComponent(brand.id)}`, json("PUT", patch));
    // Read the list again first (see setCard): a refused save must stay on screen.
    await load();
    if (res.status !== 200 || res.body.ok !== true)
      setError(brandError(res.body.error, res.status));
    else setNotice([`${brand.name} was saved.`]);
    setBusy(null);
  }

  /** Card payments on or off for one brand. Its own request: nothing typed in the card goes with it. */
  async function setCard(brand: Brand) {
    const words = cardSwitch(brand);
    if (words.blocked !== null || !window.confirm(words.confirm)) return;
    setBusy(`card:${brand.id}`);
    setError(null);
    setNotice(null);
    const res = await call(
      `/api/brand-proxy/${encodeURIComponent(brand.id)}`,
      json("PUT", { cardCheckout: words.turnOn }),
    );
    // The list is read again FIRST: reading it clears the message line, so a
    // refusal set before it would never be seen.
    await load();
    if (res.status !== 200 || res.body.ok !== true)
      setError(brandError(res.body.error, res.status));
    else setNotice([words.done]);
    setBusy(null);
  }

  async function act(businessId: string | null) {
    setBusy(`act:${businessId ?? "stop"}`);
    setError(null);
    const res = await call("/api/brand-proxy/acting", json("POST", { businessId }));
    if (res.status !== 200 || res.body.ok !== true) {
      setError(brandError(res.body.error, res.status));
      setBusy(null);
      return;
    }
    // The banner and every other page read the choice on the server: load afresh.
    window.location.reload();
  }

  /** True when the products were handed over; false when it was called off or failed. */
  async function give(brand: Brand, templateIds: string[]): Promise<boolean> {
    if (templateIds.length === 0) return false;
    const names = (unassigned ?? []).filter((t) => templateIds.includes(t.id)).map((t) => t.name);
    if (
      !window.confirm(
        `Give ${names.join(", ")} to ${brand.name}? Every item made from ${names.length === 1 ? "it" : "them"} moves too. This cannot be undone here.`,
      )
    ) {
      return false;
    }
    setBusy(`give:${brand.id}`);
    setError(null);
    setNotice(null);
    const res = await call(
      `/api/brand-proxy/${encodeURIComponent(brand.id)}/assign`,
      json("POST", { templateIds }),
    );
    const outcome = parseAssignOutcome(res.body);
    await load();
    if (res.status !== 200 || !outcome) setError(brandError(res.body.error, res.status));
    else setNotice(describeAssign(outcome, brand.name));
    setBusy(null);
    return res.status === 200 && outcome !== null;
  }

  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <Building2 className="h-6 w-6 text-primary" aria-hidden="true" />
            Brands
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            The brands on the platform. Choose one to create products for it, or give it products
            that were made with no brand.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/50 bg-destructive/10 text-destructive text-sm px-4 py-3"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-lg border border-border bg-muted/40 text-sm px-4 py-3 space-y-1"
          data-brand-notice
        >
          {notice.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add a brand
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => void create(e)}
            className="grid gap-4 sm:grid-cols-[2fr,2fr,auto] items-end"
          >
            <div className={FIELD}>
              <Label htmlFor="brand-name">Brand name</Label>
              <Input
                id="brand-name"
                required
                maxLength={120}
                placeholder="Example Brand"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className={FIELD}>
              <Label htmlFor="brand-id">Brand ID</Label>
              <Input
                id="brand-id"
                required
                placeholder="example-brand"
                value={newId}
                aria-invalid={newId !== "" && !isValidBrandId(newId)}
                aria-describedby="brand-id-help"
                onChange={(e) => {
                  setIdTouched(true);
                  setId(e.target.value);
                }}
              />
            </div>
            <Button type="submit" disabled={!canCreate}>
              {busy === "create" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                "Add"
              )}
            </Button>
            <p id="brand-id-help" className="text-xs text-muted-foreground sm:col-span-3">
              The ID is permanent. Lowercase letters, digits and hyphens, 2 to 63 characters.
            </p>
          </form>
        </CardContent>
      </Card>

      {/* Cards stay on the page while it refreshes: what is typed in them is kept. */}
      {loading && brands.length === 0 ? (
        <div className="flex items-center justify-center py-10 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin mr-2" aria-hidden="true" />
          Loading brands…
        </div>
      ) : brands.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center">
          No brands yet. Add the first one above.
        </p>
      ) : (
        brands.map((brand) => (
          <BrandCard
            // The card keeps what is typed in it. When the record itself
            // changes (a save, or an edit made elsewhere), a new key starts
            // the card again from the record, so stale text can never be
            // saved over fresh data. The card-payments switch is NOT in the
            // key: it is read straight from the record and saved on its own,
            // so switching it must not throw away what is typed here.
            key={JSON.stringify([
              brand.id,
              brand.name,
              brand.logoUrl,
              brand.treasuryWallet,
              brand.defaultMintRecipient,
            ])}
            brand={brand}
            acting={acting === brand.id}
            checklist={brandChecklist(brand, {
              teamCount: teamCounts === null ? null : (teamCounts.get(brand.id) ?? 0),
              // While staff create for another brand the product list holds
              // only that brand's products, so this one's are not known.
              products: acting !== null && acting !== brand.id ? null : products,
            })}
            unassigned={unassigned}
            busy={busy}
            onSave={(patch) => void save(brand, patch)}
            onAct={(on) => void act(on ? brand.id : null)}
            onCard={() => void setCard(brand)}
            onGive={(ids) => give(brand, ids)}
          />
        ))
      )}
    </div>
  );
}

/**
 * After-sale links (RESET-13, RESET-20): where a tap page sends this brand's
 * customers. Staff only, and its own save: a wrong address here sends real
 * customers to the wrong site, so the domains are confirmed with the brand
 * first, and tagit-services checks every link against them again.
 */
function BrandLinksForm({
  brand,
  idle,
  busy,
  onSave,
}: {
  brand: Brand;
  idle: boolean;
  busy: string | null;
  onSave: (patch: BrandPatch) => void;
}) {
  const [domainsTyped, setDomainsTyped] = useState(brand.linkDomains.join(", "));
  const [links, setLinks] = useState<Record<BrandLinkField, string>>({
    returnUrl: brand.returnUrl ?? "",
    warrantyUrl: brand.warrantyUrl ?? "",
    repairUrl: brand.repairUrl ?? "",
    storeUrl: brand.storeUrl ?? "",
  });

  const domains = parseDomainList(domainsTyped);
  const domainsProblem = domainListProblem(domains);
  const problems = Object.fromEntries(
    BRAND_LINKS.map(({ field }) => [field, linkProblem(links[field], domains)]),
  ) as Record<BrandLinkField, string | null>;
  const changed =
    domains.join() !== [...brand.linkDomains].sort().join() ||
    BRAND_LINKS.some(({ field }) => links[field].trim() !== (brand[field] ?? ""));
  const valid =
    domainsProblem === null && BRAND_LINKS.every(({ field }) => problems[field] === null);
  const fieldId = (field: string) => `brand-${brand.id}-${field}`;

  return (
    <div className="border-t border-border pt-4 space-y-3" data-brand-links={brand.id}>
      <h3 className="text-sm font-medium">After-sale links</h3>
      <p className="text-xs text-muted-foreground">
        Where a tap page sends this brand&apos;s customers. Confirm the domains with the brand by
        phone or email before you save them: a wrong address sends real customers to the wrong site.
        A button shows on the tap page only for a link that is filled in.
      </p>
      <div className={FIELD}>
        <Label htmlFor={fieldId("domains")}>The brand&apos;s web domains</Label>
        <Input
          id={fieldId("domains")}
          placeholder="example.com, shop.example.com"
          className="font-mono"
          value={domainsTyped}
          aria-invalid={domainsProblem !== null}
          onChange={(e) => setDomainsTyped(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          Plain names, separated by commas. Every link below must be on one of them.
        </p>
        {domainsProblem && (
          <p role="alert" className="text-xs text-destructive">
            {domainsProblem}
          </p>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {BRAND_LINKS.map(({ field, label }) => (
          <div className={FIELD} key={field}>
            <Label htmlFor={fieldId(field)}>{label}</Label>
            <Input
              id={fieldId(field)}
              placeholder="https://…"
              className="font-mono"
              maxLength={500}
              value={links[field]}
              aria-invalid={problems[field] !== null}
              onChange={(e) => setLinks((now) => ({ ...now, [field]: e.target.value }))}
            />
            {problems[field] && (
              <p role="alert" className="text-xs text-destructive">
                {problems[field]}
              </p>
            )}
          </div>
        ))}
      </div>
      <Button
        size="sm"
        disabled={!changed || !valid || !idle}
        data-save-links={brand.id}
        onClick={() =>
          onSave({
            linkDomains: domains,
            returnUrl: links.returnUrl.trim() || null,
            warrantyUrl: links.warrantyUrl.trim() || null,
            repairUrl: links.repairUrl.trim() || null,
            storeUrl: links.storeUrl.trim() || null,
          })
        }
      >
        {busy === `save:${brand.id}` ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          "Save links"
        )}
      </Button>
    </div>
  );
}

function BrandCard({
  brand,
  acting,
  checklist,
  unassigned,
  busy,
  onSave,
  onAct,
  onCard,
  onGive,
}: {
  brand: Brand;
  acting: boolean;
  /** The set-up checklist (ADMIN-UX-1). */
  checklist: CheckRow[];
  /** null when the list could not be loaded. */
  unassigned: UnassignedTemplate[] | null;
  busy: string | null;
  onSave: (patch: BrandPatch) => void;
  onAct: (on: boolean) => void;
  /** Switch card payments to the other state (asks first). */
  onCard: () => void;
  /** Resolves true when the products were handed over. */
  onGive: (templateIds: string[]) => Promise<boolean>;
}) {
  const [name, setName] = useState(brand.name);
  const [logoUrl, setLogoUrl] = useState(brand.logoUrl ?? "");
  const [treasury, setTreasury] = useState(brand.treasuryWallet ?? "");
  const [recipient, setRecipient] = useState(brand.defaultMintRecipient ?? "");
  const [picked, setPicked] = useState<string[]>([]);
  // A logo upload is running: Save would send the old address, so it waits.
  const [logoUploading, setLogoUploading] = useState(false);

  const changed =
    name.trim() !== brand.name ||
    logoUrl.trim() !== (brand.logoUrl ?? "") ||
    treasury.trim() !== (brand.treasuryWallet ?? "") ||
    recipient.trim() !== (brand.defaultMintRecipient ?? "");
  const valid =
    name.trim().length > 0 && isWalletOrEmpty(treasury.trim()) && isWalletOrEmpty(recipient.trim());
  const idle = busy === null && !logoUploading;
  const fieldId = (field: string) => `brand-${brand.id}-${field}`;
  const card = cardSwitch(brand);

  return (
    <Card data-brand={brand.id}>
      <CardHeader>
        <CardTitle className="text-base flex flex-wrap items-center gap-2">
          {brand.name}
          <span className="text-xs font-normal text-muted-foreground font-mono">{brand.id}</span>
          {acting && <Badge>Creating for this brand</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <BrandChecklist
          brand={brand}
          rows={checklist}
          acting={acting}
          idle={idle}
          onAct={() => onAct(true)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className={FIELD}>
            <Label htmlFor={fieldId("name")}>Brand name</Label>
            <Input
              id={fieldId("name")}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <BrandLogoField
            id={fieldId("logo")}
            brandName={brand.name}
            value={logoUrl}
            disabled={busy !== null}
            onChange={setLogoUrl}
            onUploadingChange={setLogoUploading}
          />
          <div className={FIELD}>
            <Label htmlFor={fieldId("treasury")}>Wallet that receives the brand&apos;s sales</Label>
            <Input
              id={fieldId("treasury")}
              placeholder="0x…"
              className="font-mono"
              value={treasury}
              aria-invalid={!isWalletOrEmpty(treasury.trim())}
              onChange={(e) => setTreasury(e.target.value)}
            />
          </div>
          <div className={FIELD}>
            <Label htmlFor={fieldId("recipient")}>
              Wallet that receives the brand&apos;s new items
            </Label>
            <Input
              id={fieldId("recipient")}
              placeholder="0x…"
              className="font-mono"
              value={recipient}
              aria-invalid={!isWalletOrEmpty(recipient.trim())}
              onChange={(e) => setRecipient(e.target.value)}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          A sale of the brand&apos;s item is paid to the first wallet. Every new item the brand
          makes goes to the second. A brand with no wallet set cannot make items or put them on
          sale.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={!changed || !valid || !idle}
            onClick={() =>
              onSave({
                name: name.trim(),
                logoUrl: logoUrl.trim() || null,
                treasuryWallet: treasury.trim() || null,
                defaultMintRecipient: recipient.trim() || null,
              })
            }
          >
            {busy === `save:${brand.id}` ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              "Save"
            )}
          </Button>
          <Button
            size="sm"
            variant={acting ? "outline" : "secondary"}
            disabled={!idle}
            onClick={() => onAct(!acting)}
            data-act-for={brand.id}
          >
            {acting ? "Stop creating for this brand" : "Create for this brand"}
          </Button>
        </div>

        <BrandLinksForm
          // Its own key: when the record's links change (a save, or an edit
          // made elsewhere and then Refresh), this form starts again from the
          // record, so stale links can never be saved over fresh ones. The
          // rest of the card keeps what is typed in it.
          key={JSON.stringify([
            brand.linkDomains,
            brand.returnUrl,
            brand.warrantyUrl,
            brand.repairUrl,
            brand.storeUrl,
          ])}
          brand={brand}
          idle={idle}
          busy={busy}
          onSave={onSave}
        />

        <div
          id={fieldId("card")}
          className="border-t border-border pt-4 space-y-2 scroll-mt-4"
          data-card-switch={brand.id}
        >
          <h3 className="text-sm font-medium flex flex-wrap items-center gap-2">
            Card payments
            <Badge variant={brand.cardCheckout ? "default" : "secondary"} data-card-state>
              {brand.cardCheckout ? "On" : "Off"}
            </Badge>
            <span className="text-xs font-normal text-muted-foreground">Test mode</span>
          </h3>
          <p className="text-sm">{card.state}</p>
          <p className="text-xs text-muted-foreground">
            This covers items the brand itself has on sale. An item a customer owns and sells again
            never offers Card. Only test cards work: no real money moves.
          </p>
          {card.blocked !== null && (
            <p className="text-xs text-muted-foreground" data-card-blocked>
              {card.blocked}
            </p>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={!idle || card.blocked !== null}
            onClick={onCard}
            data-card-toggle={brand.id}
          >
            {busy === `card:${brand.id}` ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              card.action
            )}
          </Button>
        </div>

        <div className="border-t border-border pt-4 space-y-3">
          <h3 className="text-sm font-medium">Give products that have no brand</h3>
          {unassigned === null ? (
            <p role="alert" className="text-sm text-destructive" data-unassigned-failed>
              Could not load the products that have no brand. Press Refresh to try again.
            </p>
          ) : unassigned.length === 0 ? (
            <p className="text-sm text-muted-foreground">Every product already has a brand.</p>
          ) : (
            <>
              <ul className="space-y-1.5">
                {unassigned.map((template) => {
                  const boxId = `give-${brand.id}-${template.id}`;
                  return (
                    <li key={template.id} className="flex items-center gap-2 text-sm">
                      <input
                        id={boxId}
                        type="checkbox"
                        className="h-4 w-4"
                        checked={picked.includes(template.id)}
                        onChange={(e) =>
                          setPicked((now) =>
                            e.target.checked
                              ? [...now, template.id]
                              : now.filter((t) => t !== template.id),
                          )
                        }
                      />
                      <label htmlFor={boxId}>
                        {template.name}
                        {template.sku ? (
                          <span className="text-muted-foreground"> · {template.sku}</span>
                        ) : null}
                        <span className="text-muted-foreground"> · {template.status}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <Button
                size="sm"
                variant="outline"
                disabled={picked.length === 0 || !idle}
                onClick={() => {
                  // The ticks are kept when the admin answers no, or it fails.
                  void onGive(picked).then((given) => {
                    if (given) setPicked([]);
                  });
                }}
                data-give-to={brand.id}
              >
                {busy === `give:${brand.id}` ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  `Give to ${brand.name}`
                )}
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
