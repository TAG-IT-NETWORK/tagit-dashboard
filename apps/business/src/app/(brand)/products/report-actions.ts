"use server";

import { redirect } from "next/navigation";

import { SIGN_IN_PATH } from "@/lib/access";
import { parseCursor } from "@/lib/brand-items";
import { parseProductId } from "@/lib/brand-product-form";
import {
  canReportItems,
  parseReportNote,
  parseReportReason,
  reportDoneCode,
  reportProblem,
} from "@/lib/brand-reporting";
import { loadBrand } from "@/lib/brand-request";
import { parseItemNumber } from "@/lib/brand-selling";
import { getBrandProduct, reportBrandItem } from "@/lib/brand-services";

/**
 * Reporting an item as lost, stolen or damaged. SERVER ONLY.
 *
 * Before anything else, like every action here:
 *   1. the session is read on the server. No brand session → sign in.
 *   2. the role is checked: a Manager, nobody else. The page hides the
 *      control from others too, but this is the check that counts here, and
 *      tagit-services checks the person against the brand's team again.
 *   3. the brand comes from the session and nothing else.
 *
 * What reaches the API is a checked item number, one of four reasons and a
 * checked note. Whether the item can be reported at all is the API's
 * decision, from the registry: an item a customer owns never can be, by a
 * brand. A report cannot be undone from this app, so the form must carry the
 * tick that says the person knows.
 */

export interface ReportState {
  problem: string | null;
  /**
   * What the form held when it was sent, to put back after a refusal: the
   * browser clears a form once its action has run. The tick is NOT put back:
   * it has to be given again for every try.
   */
  reason: string;
  note: string;
  /** Changes with every answer, so the form starts again from the values above. */
  at: number;
}

const MANAGERS_ONLY = "Only a Manager of your brand can report an item.";

/** The typed note, to hand back as it was (it may be the thing to fix), within reason. */
function typedNote(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.slice(0, 500) : "";
}

export async function reportItem(_previous: ReportState, formData: FormData): Promise<ReportState> {
  const brand = await loadBrand();
  if (brand === null) redirect(SIGN_IN_PATH);
  const { session } = brand;

  const reason = parseReportReason(formData.get("reason"));
  const refuse = (problem: string): ReportState => ({
    problem,
    reason: reason ?? "",
    note: typedNote(formData.get("note")),
    at: Date.now(),
  });
  if (!canReportItems(session.role)) return refuse(MANAGERS_ONLY);

  const number = parseItemNumber(formData.get("item"));
  if (number === null) return refuse("That could not be done. Refresh the page and try again.");
  if (reason === null) return refuse("Choose what happened to the item.");
  const note = parseReportNote(formData.get("note"));
  if (note === null) return refuse("Keep the note to 200 characters on one line, in plain text.");
  if (formData.get("understood") !== "yes") {
    return refuse("Tick the box to confirm. A report cannot be undone from here.");
  }

  const productId = parseProductId(formData.get("productId"));
  const product = productId !== null ? await getBrandProduct(session, productId) : null;
  if (product === null) return refuse("This product could not be found.");

  const result = await reportBrandItem(session, number, reason, note);
  if (result.kind !== "done" && result.kind !== "already") {
    return refuse(reportProblem(result));
  }
  const query = new URLSearchParams();
  const after = parseCursor(formData.get("after"));
  if (after !== null) query.set("after", after);
  query.set("done", reportDoneCode(result));
  redirect(`/products/${product.id}/items?${query.toString()}`);
}
