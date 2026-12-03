import "server-only";

import { COPY } from "@/lib/consumer-copy";
import type { AfterSaleAction, Offered } from "@/lib/after-sale";

import { ActionButton } from "./consumer";

/**
 * The after-sale buttons of a verified tap page (RESET-13, RESET-20).
 *
 * Each button is a plain form that POSTS to this server: no script is needed
 * to press one, and nothing is created when the page loads. The form carries
 * the tap link the page was opened with and the action, and nothing else. It
 * holds no address: the page never learns where a button leads until this
 * server has checked the tap again.
 *
 * The form has NO `rel="noreferrer"`: with it a browser posts `Origin: null`,
 * and this server could not tell its own page from a stranger's. No referrer
 * reaches the brand anyway: the redirect that follows says `no-referrer`.
 *
 * A button shows only for an action the brand has an address for. With none,
 * this renders nothing at all.
 */
export async function AfterSaleButtons({
  offered,
  picc,
  cmac,
  from,
}: {
  offered: Promise<Offered>;
  picc: string;
  cmac: string;
  /** The path of the tap page these buttons are on: where a "no" sends the shopper back. */
  from: string;
}) {
  const { actions, shop } = await offered;
  const shown: AfterSaleAction[] = [...actions, ...(shop ? (["shop"] as const) : [])];
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-after-sale="">
      {shown.map((action) => (
        <form key={action} method="post" action="/api/after-sale" data-action={action}>
          <input type="hidden" name="action" value={action} />
          <input type="hidden" name="picc" value={picc} />
          <input type="hidden" name="cmac" value={cmac} />
          <input type="hidden" name="from" value={from} />
          <ActionButton>{COPY.afterSale.buttons[action]}</ActionButton>
        </form>
      ))}
      <p className="text-center text-[13px] leading-[18px] text-muted">{COPY.afterSale.opens}</p>
    </div>
  );
}
