/**
 * The wallet purchase, between "the payment was sent" and "the item is asked
 * for" (found on the first real wallet purchase, 2026-12-07).
 *
 * Two rules of the API server decide what this page has to do, and the page
 * broke both:
 *
 * 1. A PAYMENT IS A PLAIN TRANSFER. The API server counts a payment only when
 *    the transaction itself goes from the buyer's own wallet straight to the
 *    USDC contract (tagit-services `verifyPayment`, REQ-S-28). A payment whose
 *    fee is paid by someone else is not sent that way: it travels through
 *    other contracts, and the API server refuses it, after the buyer's money
 *    has moved. So this page must NOT ask the wallet provider to sponsor the
 *    fee. The buyer's wallet pays its own small fee. (Sponsoring the fee
 *    needs the API server's rule changed first, with its security review.)
 *
 * 2. A PAYMENT COUNTS ONCE IT IS A FEW BLOCKS DEEP. The API server wants three
 *    confirmations (`SETTLE_MIN_CONFIRMATIONS`). Asked the moment the wallet
 *    hands back a transaction hash, it answers "not confirmed yet", and the
 *    buyer has paid for an item that is not handed over. So this page waits
 *    for the payment to be mined and deep enough, and only then asks; and if
 *    the API server's own view of the chain is a block behind, it asks again.
 *
 * PURE: no wallet, no fetch. The wallet's provider and the request are passed
 * in, so every branch is unit-tested.
 */

/** What the API server asks for is 3. One more, for a server that is a block behind this wallet's node. */
export const PAYMENT_CONFIRMATIONS = 4;
/** How often the chain is asked while waiting. Base makes a block every 2 seconds. */
export const PAYMENT_POLL_MS = 1_500;
/** How long to wait for a payment before asking the API server anyway. */
export const PAYMENT_TIMEOUT_MS = 90_000;
/** How often the API server is asked again while it says "not confirmed yet". */
export const SETTLE_TRIES = 6;
export const SETTLE_RETRY_MS = 2_500;
/** The API server's word for "the payment is real but not deep enough yet". */
export const PAYMENT_UNCONFIRMED = "PAYMENT_UNCONFIRMED";

/** The one method of a wallet provider this needs (EIP-1193). */
export interface ChainReader {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

export type PaymentWait =
  /** Mined, successful and deep enough. */
  | "confirmed"
  /** Mined and failed: no money moved. */
  | "reverted"
  /** Not seen deep enough in time. Nothing is known: the API server decides. */
  | "timeout";

/** A JSON-RPC quantity ("0x1a") as a number, or null for anything else. */
export function readQuantity(value: unknown): number | null {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{1,13}$/.test(value)) return null;
  const n = Number.parseInt(value, 16);
  return Number.isSafeInteger(n) ? n : null;
}

interface WaitOptions {
  confirmations?: number;
  pollMs?: number;
  timeoutMs?: number;
  /** Injected in tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Wait until the payment is mined and `confirmations` blocks deep.
 *
 * Never rejects and never says "confirmed" on a guess: a provider that fails,
 * or answers something this cannot read, counts as "not yet".
 */
export async function waitForPayment(
  reader: ChainReader,
  hash: string,
  options: WaitOptions = {},
): Promise<PaymentWait> {
  const confirmations = options.confirmations ?? PAYMENT_CONFIRMATIONS;
  const pollMs = options.pollMs ?? PAYMENT_POLL_MS;
  const timeoutMs = options.timeoutMs ?? PAYMENT_TIMEOUT_MS;
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? Date.now;
  const deadline = now() + timeoutMs;

  for (;;) {
    try {
      const receipt = (await reader.request({
        method: "eth_getTransactionReceipt",
        params: [hash],
      })) as { status?: unknown; blockNumber?: unknown } | null;
      if (receipt && typeof receipt === "object") {
        const status = readQuantity(receipt.status);
        const minedIn = readQuantity(receipt.blockNumber);
        if (status === 0) return "reverted";
        if (status === 1 && minedIn !== null) {
          const head = readQuantity(await reader.request({ method: "eth_blockNumber" }));
          if (head !== null && head - minedIn >= confirmations) return "confirmed";
        }
      }
    } catch {
      // Not an answer. Ask again.
    }
    if (now() >= deadline) return "timeout";
    await sleep(pollMs);
  }
}

export interface SettleAnswer {
  status: number;
  /** The parsed body, or null when there was none. */
  data: { ok?: unknown; code?: unknown; explorerUrl?: unknown } | null;
}

/**
 * Ask for the item. While the API server answers "not confirmed yet", ask
 * again a few times: its node can be a block or two behind the wallet's.
 * Every other answer is returned as it is, at once. Never asks more than
 * `tries` times, and a request that throws is not repeated: it may have gone
 * through.
 */
export async function settleWhenConfirmed(
  ask: () => Promise<SettleAnswer>,
  options: { tries?: number; retryMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<SettleAnswer> {
  const tries = Math.max(1, options.tries ?? SETTLE_TRIES);
  const retryMs = options.retryMs ?? SETTLE_RETRY_MS;
  const sleep = options.sleep ?? realSleep;
  let answer = await ask();
  for (let n = 1; n < tries && answer.data?.code === PAYMENT_UNCONFIRMED; n++) {
    await sleep(retryMs);
    answer = await ask();
  }
  return answer;
}
