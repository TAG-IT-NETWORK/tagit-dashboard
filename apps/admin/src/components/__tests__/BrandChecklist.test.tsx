import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { BrandChecklist } from "../brand-checklist";
import { brandChecklist } from "@/lib/brand-checklist";
import type { Brand } from "@/lib/brands";

/** ADMIN-UX-1: a brand is shown as set up only when that is known (Codex, #126). */

const WALLET = "0x52908400098527886E0F7030069857D2E4169EE7";
const READY: Brand = {
  id: "visora",
  name: "Visora",
  logoUrl: "https://media.example/logo.png",
  treasuryWallet: WALLET,
  defaultMintRecipient: WALLET,
  cardCheckout: true,
  linkDomains: ["visora.example"],
  returnUrl: "https://visora.example/returns",
  warrantyUrl: null,
  repairUrl: null,
  storeUrl: null,
};
const PRODUCT = {
  id: "tpl_1",
  name: "Visora One",
  businessId: "visora",
  status: "published",
  version: 1,
  itemsCount: 3,
};

const renderFor = (extras: Parameters<typeof brandChecklist>[1]) =>
  render(
    <BrandChecklist
      brand={READY}
      rows={brandChecklist(READY, extras)}
      acting={false}
      idle
      onAct={vi.fn()}
    />,
  );

describe("BrandChecklist: set up, or not known", () => {
  it("everything done: says the brand is set up", () => {
    renderFor({ teamCount: 1, products: [PRODUCT] });
    expect(screen.getByText("Visora is set up.")).toBeInTheDocument();
  });

  it("team and products unknown: never 'set up', says what was not checked", () => {
    const { container } = renderFor({ teamCount: null, products: null });
    expect(screen.queryByText(/is set up/)).not.toBeInTheDocument();
    const note = container.querySelector("[data-brand-not-known]");
    expect(note).toHaveTextContent(
      "Could not be checked from here: a team member for the brand, a published product, items made.",
    );
  });

  it("something to do still shows the next step, not the note", () => {
    const { container } = renderFor({ teamCount: 0, products: null });
    expect(
      screen.getByRole("region", { name: "Next for Visora: a team member for the brand" }),
    ).toBeInTheDocument();
    expect(container.querySelector("[data-brand-not-known]")).toBeNull();
  });
});
