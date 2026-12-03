/**
 * The finished tap, for both tap routes (/sun and /01/…).
 *
 * This is the server half: it waits for the run (the checking frame shows
 * meanwhile), asks @/lib/tap-page what the page may show, and hands that to
 * <TapResult> together with the interactive parts. All wording and layout live
 * in <TapResult>; all decisions about authenticity live in @/lib/resolve.
 *
 * WHAT IS DELIBERATELY NOT PASSED ON. The run knows the owner's address and
 * the reason a failed check failed. Neither leaves @/lib/tap-page: the model
 * it returns simply has no field for them.
 */
import "server-only";

import { Suspense } from "react";

import type { Offered } from "@/lib/after-sale";
import { COPY, TAP_RESULT_KIND } from "@/lib/consumer-copy";
import { withinDeadline } from "@/lib/deadline";
import type { RatingsView } from "@/lib/ratings";
import type { AssetLookup } from "@/lib/services";
import { startTapLookups, type TapLookups } from "@/lib/tap-lookups";
import { tapPageModel, type TechLink, type TechRow } from "@/lib/tap-page";
import { historyStatusOf } from "@/lib/tap-view";
import type { TapRun } from "@/lib/tap-run";
import { logTap } from "@/lib/tap-timing";

import { AfterSaleButtons } from "./after-sale";
import { BuyWidget } from "./buy-widget";
import { HeroImage } from "./hero-image";
import { ProvenanceTimeline } from "./provenance-timeline";
import { RateWidget } from "./rate-widget";
import { RatingLine, ReviewsContent, ReviewsLoading, ReviewsRow } from "./rating-summary";
import { TapResult } from "./tap-result";

/**
 * Reviews arrive after the verdict. Their row is part of the page from the
 * first moment (see <ReviewsRow>); this is what goes inside it when they land.
 */
async function Reviews({
  ratings,
  tokenId,
  productName,
}: {
  ratings: Promise<RatingsView | null>;
  tokenId: string;
  productName: string;
}) {
  return (
    <ReviewsContent
      view={await ratings}
      write={<RateWidget tokenId={tokenId} productName={productName} />}
      late
    />
  );
}

/**
 * How long the one line under the product's name is waited for, counted from
 * the moment the verdict is sent. The checking frame covers the page for
 * about a second after that (see stage.module.css), so a line sent within
 * this time lands unseen. A later one would push the price and the buy button
 * down in front of the shopper, so it is left out; the rating is in the
 * reviews row either way.
 */
export const RATING_LINE_DEADLINE_MS = 600;

/** The same reviews, as the one line under the product's name — if they are quick. */
async function Rating({ ratings }: { ratings: Promise<RatingsView | null> }) {
  return <RatingLine view={await withinDeadline(ratings, RATING_LINE_DEADLINE_MS)} late />;
}

export async function TapVerdict({
  run,
  route,
  retryHref,
  tap,
  serviceNotice = false,
  extra,
}: {
  run: TapRun<TapLookups>;
  /** The route's name in the tap log, e.g. "/sun". */
  route: string;
  /** This same tap again. */
  retryHref: string;
  /** The tap link this page was opened with: what an after-sale button posts back. */
  tap?: { picc: string; cmac: string; path: string };
  /** The shopper was sent back here because a button could not be followed. */
  serviceNotice?: boolean;
  /**
   * Route-specific technical rows and links (the GS1 route adds its own). The
   * links are built once the record number is known; it is null when the tap
   * did not lead to an item.
   */
  extra?: { rows: TechRow[]; links: (recordNumber: string | null) => TechLink[] };
}) {
  const { timer } = run;
  const res = await run.resolution;

  // The item record was requested when the tag resolved; the fallback only
  // runs if that callback somehow did not fire.
  let lookup: AssetLookup | null = null;
  let ratings: Promise<RatingsView | null> | null = null;
  let afterSale: Promise<Offered> | null = null;
  if (res.kind === "resolved") {
    const lookups = run.item() ?? startTapLookups(res.tokenId.toString(), timer);
    lookup = await lookups.product;
    // NOT awaited: reviews stream in below and never hold the verdict back.
    ratings = lookups.ratings;
    // NOT awaited either: the buttons stream in when the answer is there.
    afterSale = lookups.afterSale;
  }
  // An earlier check opened again is logged as such, so the two can be told
  // apart in the tap log.
  logTap(
    route,
    res.kind === "resolved" && res.link.kind === "again" ? "resolved-again" : res.kind,
    timer,
  );

  const model = tapPageModel({
    res,
    lookup,
    stepsSeen: run.stepsSeen(),
    tookMs: timer.spans().total ?? 0,
    extra,
  });
  const { product, recordNumber: tokenId } = model;
  // After the sale: only on a verified result, and only when the page knows
  // the tap link to post back. With nothing offered it renders nothing.
  const service =
    afterSale && tap && TAP_RESULT_KIND[model.state] === "verified" ? (
      <Suspense fallback={null}>
        <AfterSaleButtons offered={afterSale} picc={tap.picc} cmac={tap.cmac} from={tap.path} />
      </Suspense>
    ) : undefined;

  return (
    <TapResult
      state={model.state}
      product={product}
      recordNumber={tokenId}
      technical={model.technical}
      detailsCheck={model.detailsCheck}
      missingDetails={model.missingDetails}
      repeat={model.repeat}
      retryHref={retryHref}
      serviceNotice={serviceNotice}
      progress={model.progress}
      timing={timer.header()}
      slots={
        product && tokenId
          ? {
              service,
              photo: product.photo ? (
                <HeroImage
                  src={product.photo.url}
                  alt={COPY.product.photoAlt(product.name)}
                  lqip={product.photo.lqip}
                  priority
                />
              ) : undefined,
              // Price comes from the pricing API inside the widget; it hides
              // itself when there is no live listing.
              buy: model.show.buy ? (
                <BuyWidget tokenId={tokenId} productName={product.name} />
              ) : undefined,
              rating:
                ratings && model.show.reviews ? (
                  <Suspense fallback={null}>
                    <Rating ratings={ratings} />
                  </Suspense>
                ) : undefined,
              reviews:
                ratings && model.show.reviews ? (
                  <ReviewsRow needsScript>
                    <Suspense fallback={<ReviewsLoading />}>
                      <Reviews ratings={ratings} tokenId={tokenId} productName={product.name} />
                    </Suspense>
                  </ReviewsRow>
                ) : undefined,
              history: model.show.history ? (
                <ProvenanceTimeline
                  tokenId={tokenId}
                  brand={product.brand}
                  status={historyStatusOf(model.state)}
                />
              ) : undefined,
            }
          : service
            ? { service }
            : undefined
      }
    />
  );
}
