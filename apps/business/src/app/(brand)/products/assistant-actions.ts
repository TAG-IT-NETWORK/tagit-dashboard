"use server";

import { revalidatePath } from "next/cache";

import { assistantConfirmEnabled } from "@/lib/assistant/config";
import { confirmPreferred } from "@/lib/assistant/preference";
import { doneWords } from "@/lib/assistant/proposal";
import { parseProductId } from "@/lib/brand-product-form";
import { loadBrand } from "@/lib/brand-request";
import {
  canSellItems,
  parseItemNumber,
  parseSaleIntent,
  parseSalePrice,
  saleProblem,
} from "@/lib/brand-selling";
import { getBrandProduct, setBrandItemSale } from "@/lib/brand-services";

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
