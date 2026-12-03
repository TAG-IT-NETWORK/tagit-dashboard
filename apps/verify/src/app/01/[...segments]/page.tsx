/**
 * GS1 Digital Link resolver — the TAG IT DPP landing page.
 *
 * Matches  /01/{GTIN}/21/{serial}?picc=<hex>&cmac=<hex>  (the folder name "01"
 * is the GS1 primary-key AI; the catch-all captures GTIN + qualifier segments).
 *
 * On every tap:
 *   1. verify the SUN crypto from the query  → "is this tag genuine & fresh?"
 *   2. resolve the on-chain twin via the decrypted UID
 *   3. show the result the same way /sun does: the checking frame, then one of
 *      the 12 approved states (<Checking>, <TapVerdict>)
 *
 * Identity (GTIN/serial) comes from the static URL path; proof-of-presence
 * (picc/cmac) from the SUN query the chip rewrites each tap. The identity and
 * the link to the machine-readable passport (a W3C Verifiable Credential,
 * served at /api/dpp/...) sit in the page's Technical details.
 *
 * Server component — the SDM master key + RPC stay on the Vercel Node runtime.
 */
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";

import { Checking } from "@/components/checking";
import type { TechLink, TechRow } from "@/components/consumer";
import { TapResult } from "@/components/tap-result";
import { TapVerdict } from "@/components/tap-verdict";
import { SERVICE_NOTICE_LATER } from "@/lib/after-sale";
import { COPY } from "@/lib/consumer-copy";
import { parseGs1Path } from "@/lib/gs1";
import { tapContextOf } from "@/lib/tap-context";
import { tapCountryOf } from "@/lib/tap-country";
import { tapDeviceOf } from "@/lib/tap-device";
import { startTapLookups } from "@/lib/tap-lookups";
import { startTapRun } from "@/lib/tap-run";

export const dynamic = "force-dynamic"; // always re-verify; never cache

/** The tab name and link preview in the shopper's words, not the site default. */
export const metadata: Metadata = { ...COPY.linkPreview };

interface PageProps {
  params: Promise<{ segments: string[] }>;
  searchParams: Promise<{ picc?: string; cmac?: string; linkType?: string; service?: string }>;
}

export default async function Gs1ResolverPage({ params, searchParams }: PageProps) {
  const { segments } = await params;
  const link = parseGs1Path(segments);
  const { picc, cmac, service } = await searchParams;

  // What the link itself says about the product. Technical details only.
  const identity: TechRow[] = [
    ...(link.gtin ? [{ label: COPY.technical.productNumber, value: link.gtin }] : []),
    ...(link.serial ? [{ label: COPY.technical.serial, value: link.serial }] : []),
  ];

  // Identity-only fallback: a static carrier (no SUN) can't prove presence, so
  // nothing was checked. Ask for a tap.
  if (!picc || !cmac) {
    return <TapResult state="linkIncomplete" technical={{ rows: identity, links: [] }} />;
  }

  // Start the check and return at once (TAP-T07): the frame below is sent
  // straight away and the result streams into its place when the check is
  // done. The item record only needs the token id, so it is requested the
  // moment the tag resolves — while the item-state reads run, not after them.
  // The device id lets this phone open its own link again for a few minutes;
  // the link itself is opened only once (TAP-T10, see @/lib/resolve).
  const requestHeaders = await headers();
  const device = tapDeviceOf(requestHeaders);
  // The country only, for the brand's tap numbers (TAP-T18).
  const country = tapCountryOf(requestHeaders);
  const context = tapContextOf(requestHeaders);
  const run = startTapRun(picc, cmac, startTapLookups, {
    device,
    ...(country ? { country } : {}),
    ...(context ? { context } : {}),
  });
  const path = `/01/${segments.map(encodeURIComponent).join("/")}`;
  const query = new URLSearchParams({ picc, cmac }).toString();
  const again = `${path}?${query}`;

  // The machine-readable passport for this same tap (the live SUN params are
  // kept on the link). By product number when the link carries one, otherwise
  // by record number once the tap has resolved to an item. It is this same
  // link opened a second time, so it answers only for the phone that opened
  // this page, and only for a few minutes.
  const serialSeg = link.serial ? `/21/${encodeURIComponent(link.serial)}` : "";
  const passport = (recordNumber: string | null): TechLink[] => {
    const href = link.gtin
      ? `/api/dpp/01/${link.gtin}${serialSeg}?${query}`
      : recordNumber
        ? `/api/dpp/token/${recordNumber}?${query}`
        : null;
    return href ? [{ label: COPY.technical.machinePassport, href }] : [];
  };

  return (
    <Suspense
      fallback={<Checking tagRead={run.tagRead} secondTick={run.secondTick} retryHref={again} />}
    >
      <TapVerdict
        run={run}
        route="/01"
        retryHref={again}
        tap={{ picc, cmac, path }}
        serviceNotice={service === SERVICE_NOTICE_LATER}
        extra={{ rows: identity, links: passport }}
      />
    </Suspense>
  );
}
