"use server";

import { revalidatePath } from "next/cache";

import { assistantConfirmEnabled } from "@/lib/assistant/config";
import { confirmPreferred } from "@/lib/assistant/preference";
import { doneWords, itemCount } from "@/lib/assistant/proposal";
import {
  canMakeItems,
  parseQuantity,
  parseRunFacts,
  parseRunId,
  startProblem,
  takesRunFacts,
  type RunFactField,
} from "@/lib/brand-make-items";
import { parseProductId } from "@/lib/brand-product-form";
import { loadBrand } from "@/lib/brand-request";
import type { BrandSession } from "@/lib/brand-session";
import {
  canSellItems,
  parseItemNumber,
  parseSaleIntent,
  parseSalePrice,
  saleProblem,
} from "@/lib/brand-selling";
import {
  createBrandRun,
  getBrandProduct,
  getBrandRun,
  setBrandItemSale,
  startBrandRun,
} from "@/lib/brand-services";

/**
 * Confirm a change Ask TAG IT drafted (put on sale, new price, off sale).
 * SERVER ONLY.
 *
 * The draft comes back from the browser and is trusted for nothing: this
 * runs the same checks, in the same order, as the form on the Items page
 * (sellItem in ./sell-actions.ts):
 *   1. the session, read on the server; no brand session, no change;
 *   2. a Manager, nobody else;
 *   3. the brand from the session; the product is loaded under it first;
 *   4. a checked item number, one of three actions, a checked price.
 * tagit-services then decides whether the item can be sold at all, and pays
 * only the brand's own sale wallet. The model never calls this: a person
 * presses Confirm.
 */

export interface ConfirmResult {
  ok: boolean;
  message: string;
}

const MANAGERS_ONLY = "Only a Manager of your brand can change what is on sale.";
const STALE = "This draft could not be used. Ask again and confirm the new card.";
const SWITCHED_OFF =
  "Confirm from the chat is off for you. Turn it on in Settings, or make this change on the product's Items page.";
const CONFIRM_OFF =
  "Confirming from Ask TAG IT is not switched on. Make this change on the product's Items page.";

export async function confirmSaleProposal(raw: unknown): Promise<ConfirmResult> {
  const brand = await loadBrand();
  if (brand === null) return { ok: false, message: "Your session ended. Sign in again." };
  // Off until the assistant's STRIDE is signed off (lib/assistant/config.ts).
  if (!assistantConfirmEnabled()) return { ok: false, message: CONFIRM_OFF };
  const { session } = brand;
  if (!canSellItems(session.role)) return { ok: false, message: MANAGERS_ONLY };
  // The Manager's own switch in Settings.
  if (!(await confirmPreferred())) return { ok: false, message: SWITCHED_OFF };

  if (typeof raw !== "object" || raw === null) return { ok: false, message: STALE };
  const draft = raw as Record<string, unknown>;
  const intent = parseSaleIntent(draft.intent);
  const item = parseItemNumber(draft.item);
  const productId = parseProductId(draft.productId);
  if (intent === null || item === null || productId === null) return { ok: false, message: STALE };
  const price = intent === "delist" ? null : parseSalePrice(draft.price);
  if (intent !== "delist" && price === null) return { ok: false, message: STALE };

  const product = await getBrandProduct(session, productId);
  if (product === null) return { ok: false, message: "This product could not be found." };

  const result = await setBrandItemSale(session, item, intent, price);
  if (result.kind !== "done") return { ok: false, message: saleProblem(result) };

  revalidatePath(`/products/${product.id}`);
  revalidatePath(`/products/${product.id}/items`);
  return { ok: true, message: doneWords(intent, item, price) };
}

// ── A run of new items (signed off 2026-12-10, SEC-RESET-002) ───────────────

export interface SetUpResult extends ConfirmResult {
  /** The run that was set up; nothing is made until it is started. */
  runId?: string;
}

const MAKERS_ONLY = "Only a Manager of your brand can make items.";
const MAKE_SWITCHED_OFF =
  "Confirm from the chat is off for you. Turn it on in Settings, or make these items on the product's Make items page.";
const MAKE_CONFIRM_OFF =
  "Confirming from Ask TAG IT is not switched on. Make these items on the product's Make items page.";
const NOTHING_MADE = "Nothing was made.";
/** A set-up whose answer was lost may still have filed a waiting run. */
const SET_UP_UNSURE =
  "We could not confirm that the run was set up. Nothing was made. Check the runs on the product's Make items page before pressing again.";
/** A start whose answer was lost may have started: never say that nothing was made. */
const START_UNSURE =
  "We could not confirm that it started. Open the run page to check before you press Start again or set up another run.";

const START_ELSEWHERE =
  "The run is already set up and waiting: start it on the product's Make items page, under its runs. Nothing was made.";

/**
 * The same gates as every press: the session, TAG IT's switch, a Manager,
 * their own switch. On press 2 a run is already set up, so the words for
 * a switch turned off in between say where to start it instead.
 */
async function makeGate(
  press: "set-up" | "start",
): Promise<{ problem: string } | { session: BrandSession }> {
  const brand = await loadBrand();
  if (brand === null) return { problem: "Your session ended. Sign in again." };
  if (!assistantConfirmEnabled()) {
    return { problem: press === "start" ? START_ELSEWHERE : MAKE_CONFIRM_OFF };
  }
  if (!canMakeItems(brand.session.role)) return { problem: MAKERS_ONLY };
  if (!(await confirmPreferred())) {
    return { problem: press === "start" ? START_ELSEWHERE : MAKE_SWITCHED_OFF };
  }
  return { session: brand.session };
}

/** Whether the draft carried a lot or a date at all. */
function namesFacts(facts: unknown): boolean {
  if (typeof facts !== "object" || facts === null) return false;
  const sent = facts as Record<string, unknown>;
  return (["lot", "madeOn", "bestBefore"] as const).some(
    (field) => typeof sent[field] === "string" && (sent[field] as string).trim() !== "",
  );
}

/**
 * Press 1: set up a run Ask TAG IT drafted. NOTHING is made: this is the
 * Make items page's first step (prepareItems in ./make-actions.ts), with the
 * same checks: a Manager, a product loaded under the brand and published,
 * 1 to 100 items, and a lot and dates only for a product that keeps them
 * (anything else the browser sent is ignored, not passed on).
 */
export async function setUpMakeProposal(raw: unknown): Promise<SetUpResult> {
  const gate = await makeGate("set-up");
  if ("problem" in gate) return { ok: false, message: gate.problem };
  const { session } = gate;

  if (typeof raw !== "object" || raw === null) return { ok: false, message: STALE };
  const draft = raw as Record<string, unknown>;
  const productId = parseProductId(draft.productId);
  const quantity =
    typeof draft.quantity === "number" && Number.isSafeInteger(draft.quantity)
      ? parseQuantity(String(draft.quantity))
      : null;
  if (productId === null || quantity === null) return { ok: false, message: STALE };

  const product = await getBrandProduct(session, productId);
  if (product === null) return { ok: false, message: "This product could not be found." };
  if (product.state !== "live" && product.state !== "live-with-changes") {
    return {
      ok: false,
      message: `This product has to be published before items can be made. ${NOTHING_MADE}`,
    };
  }

  let facts = null;
  if (takesRunFacts(product.publishedCategory)) {
    const sent =
      typeof draft.facts === "object" && draft.facts !== null
        ? (draft.facts as Record<string, unknown>)
        : {};
    const parsed = parseRunFacts((field: RunFactField) => sent[field]);
    if (!parsed.ok) return { ok: false, message: STALE };
    facts = parsed.facts;
  } else if (namesFacts(draft.facts)) {
    // The card shows a lot or dates this product no longer keeps: setting the
    // run up without them would not be what the Manager read.
    return { ok: false, message: STALE };
  }

  const runId = await createBrandRun(session, product.id, quantity, facts);
  if (runId === null) return { ok: false, message: SET_UP_UNSURE };
  revalidatePath(`/products/${product.id}`);
  return {
    ok: true,
    runId,
    message: `A run of ${itemCount(quantity)} is set up. Nothing is made until you start it.`,
  };
}

/**
 * Press 2: start a run that press 1 set up. Its items are made, and that
 * cannot be undone. The Make items page's second step (startItems): the run
 * must be filed under this product, which is this brand's, and only a run
 * that is waiting (or failed) is started, so a second press makes nothing
 * more; tagit-services also claims the run before making anything.
 */
export async function startMadeRun(raw: unknown): Promise<ConfirmResult> {
  const gate = await makeGate("start");
  if ("problem" in gate) return { ok: false, message: gate.problem };
  const { session } = gate;

  if (typeof raw !== "object" || raw === null) return { ok: false, message: STALE };
  const draft = raw as Record<string, unknown>;
  const productId = parseProductId(draft.productId);
  const runId = parseRunId(draft.runId);
  if (productId === null || runId === null) return { ok: false, message: STALE };

  const product = await getBrandProduct(session, productId);
  const run = product !== null ? await getBrandRun(session, product.id, runId) : null;
  if (product === null || run === null) {
    return { ok: false, message: "This run could not be found." };
  }
  let state = run.state;
  if (state === "waiting" || state === "failed") {
    const result = await startBrandRun(session, run.id);
    if (result.kind === "failed") {
      // No clear answer: the run may have started anyway. Read it again and
      // say it started only if it shows so; never say that nothing was made,
      // or the Manager may set up a second run of the same items.
      const again = await getBrandRun(session, product.id, run.id);
      if (again === null || again.state === "waiting" || again.state === "failed") {
        return { ok: false, message: START_UNSURE };
      }
      state = again.state;
    } else if (result.kind !== "started") {
      return { ok: false, message: startProblem(result, run.size) };
    }
  }
  revalidatePath(`/products/${product.id}`);
  revalidatePath(`/products/${product.id}/make/${run.id}`);
  return {
    ok: true,
    message:
      state === "made"
        ? `These ${itemCount(run.size)} are already made.`
        : `Making ${itemCount(run.size)} now. It can take a few minutes.`,
  };
}
