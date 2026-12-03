import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { COPY } from "@/lib/consumer-copy";
import type { Offered } from "@/lib/after-sale";
import { AfterSaleButtons } from "../after-sale";

/**
 * The after-sale buttons of a verified tap page (RESET-13, RESET-20). Each is
 * a plain form that posts to this server: it works without scripts, creates
 * nothing when the page loads, and holds no address.
 */

const PICC = "00112233445566778899AABBCCDDEEFF";
const CMAC = "0011223344556677";
const FROM = "/01/09506000134352/21/SN-1";

async function html(offered: Offered): Promise<string> {
  const node = await AfterSaleButtons({
    offered: Promise.resolve(offered),
    picc: PICC,
    cmac: CMAC,
    from: FROM,
  });
  return node === null ? "" : renderToStaticMarkup(node);
}

const forms = (markup: string) =>
  [...markup.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map((m) => m[0]);

describe("the after-sale buttons", () => {
  it("shows a button for each action the brand offers, in a fixed order, and shop again last", async () => {
    const markup = await html({ actions: ["return", "repair"], shop: true });
    expect(forms(markup).map((f) => /data-action="([a-z]+)"/.exec(f)![1])).toEqual([
      "return",
      "repair",
      "shop",
    ]);
    expect(markup).toContain(COPY.afterSale.buttons.return);
    expect(markup).toContain(COPY.afterSale.buttons.repair);
    expect(markup).toContain(COPY.afterSale.buttons.shop);
    expect(markup).not.toContain(COPY.afterSale.buttons.warranty);
    expect(markup).toContain(COPY.afterSale.opens.replace("'", "&#x27;"));
  });

  it("shows nothing at all when the brand offers nothing", async () => {
    expect(await html({ actions: [], shop: false })).toBe("");
  });

  it("shows shop again alone when that is all there is", async () => {
    const markup = await html({ actions: [], shop: true });
    expect(forms(markup)).toHaveLength(1);
    expect(markup).toContain(COPY.afterSale.buttons.shop);
  });

  it("every button is a form that POSTS to this server, with the tap link and the action and nothing else", async () => {
    const markup = await html({ actions: ["return", "warranty", "repair"], shop: true });
    for (const form of forms(markup)) {
      const opening = /^<form\b[^>]*>/.exec(form)![0];
      expect(opening).toContain('method="post"');
      expect(opening).toContain('action="/api/after-sale"');
      // No rel="noreferrer": with it a browser posts `Origin: null`, and this
      // server could not tell its own page from a stranger's.
      expect(opening).not.toContain("noreferrer");
      expect(opening).not.toMatch(/\brel=/);
      const fields = [
        ...form.matchAll(/<input type="hidden" name="([a-z]+)" value="([^"]*)"/g),
      ].map((m) => [m[1], m[2]]);
      expect(fields.map(([name]) => name)).toEqual(["action", "picc", "cmac", "from"]);
      expect(Object.fromEntries(fields)).toMatchObject({ picc: PICC, cmac: CMAC, from: FROM });
      expect(form).toMatch(/<button type="submit"/);
    }
  });

  it("holds no address and no link: the page does not know where a button leads", async () => {
    const markup = await html({ actions: ["return", "warranty", "repair"], shop: true });
    expect(markup).not.toMatch(/https?:/);
    expect(markup).not.toMatch(/<a\b/);
    expect(markup).not.toMatch(/\bhref=/);
  });

  it("needs no script to be pressed", async () => {
    const markup = await html({ actions: ["return"], shop: false });
    expect(markup).not.toMatch(/<script|onclick|data-needs-script/i);
  });
});
