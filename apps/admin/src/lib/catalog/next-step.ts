/**
 * What to do after the product page (ADMIN-UX-1). Pure, so it is tested
 * without a browser. The product page shows it as one large button:
 *
 *   never published → publish (items are made only from a published product)
 *   published, no items yet → make items
 *   published, items made → make more items (tags waiting are at the station)
 *   archived → nothing
 */

import { templateGaps, type PublishState } from "@/lib/catalog/template-logic";
import type { TemplateDto } from "@/lib/catalog/template-types";

export interface TemplateNext {
  kind: "publish" | "make-items" | "make-more";
  title: string;
  detail: string;
  action: string;
}

export function templateNextStep(
  template: TemplateDto,
  publishState: PublishState,
): TemplateNext | null {
  if (template.status === "archived") return null;

  if (publishState.latestVersion === 0) {
    const missing = templateGaps(template).length;
    return {
      kind: "publish",
      title: "Next: publish this product",
      detail:
        missing > 0
          ? `Items are made only from a published product. The Publish panel lists ${missing === 1 ? "the 1 thing" : `the ${missing} things`} still to add.`
          : "Items are made only from a published product. Press Publish in the Publish panel.",
      action: "Go to Publish",
    };
  }

  const unpublished = publishState.workingDirty
    ? " The working copy has changes that are not published yet: publish first if new items should carry them."
    : "";
  const items = template.itemsCount ?? 0;
  if (items === 0) {
    return {
      kind: "make-items",
      title: "Next: make items",
      detail: `v${publishState.latestVersion} is published. Make a batch of items from it, then attach a tag to each one at the binding station.${unpublished}`,
      action: "Make items",
    };
  }
  return {
    kind: "make-more",
    title: "Make more items",
    detail: `${items} item${items === 1 ? "" : "s"} made from this product so far. Items still waiting for a tag are listed at the Binding Station.${unpublished}`,
    action: "Make items",
  };
}
