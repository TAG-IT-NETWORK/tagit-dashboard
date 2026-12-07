import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  firstWithin,
  PAYMENT_CONFIRMATIONS,
  PAYMENT_UNCONFIRMED,
  readQuantity,
  settleWhenConfirmed,
  waitForPayment,
  type ChainReader,
  type SettleAnswer,
} from "../payment-confirm";

/**
 * The wallet purchase between "payment sent" and "item asked for".
 *
 * Found on the first real wallet purchase (2026-12-07): the page asked the
 * wallet provider to pay the fee, which the API server refuses a payment for,
 * and it asked for the item before the payment was deep enough to count.
 */

const HASH = `0x${"ab".repeat(32)}`;
const hex = (n: number) => `0x${n.toString(16)}`;

/** A chain that plays back a script: one entry per look at the receipt. */
function chain(script: Array<{ receipt: unknown; head?: unknown } | Error>) {
  const asked: string[] = [];
  let step = 0;
  let current = script[0]!;
  const reader: ChainReader = {
    async request({ method, params }) {
      asked.push(method);
      if (method === "eth_getTransactionReceipt") {
        expect(params).toEqual([HASH]);
        current = script[Math.min(step, script.length - 1)]!;
        step += 1;
        if (current instanceof Error) throw current;
        return current.receipt;
      }
      if (method === "eth_blockNumber") {
        if (current instanceof Error) throw current;
        return current.head;
      }
      throw new Error(`unexpected ${method}`);
    },
  };
  return { reader, asked, looks: () => step };
}

/**
 * A clock that only moves when the code sleeps. A look at the chain never
 * "takes too long" on it, unless a test passes its own `giveUp`.
 */
function clock() {
  let t = 0;
  const slept: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      slept.push(ms);
      t += ms;
    },
    giveUp: () => new Promise<void>(() => {}),
    slept,
  };
}

const mined = (block: number, status = 1) => ({ status: hex(status), blockNumber: hex(block) });

describe("readQuantity", () => {
  it("reads a hex quantity and nothing else", () => {
    expect(readQuantity("0x0")).toBe(0);
    expect(readQuantity("0x1")).toBe(1);
    expect(readQuantity("0x1a2b")).toBe(0x1a2b);
    for (const bad of [
      "",
      "0x",
      "1",
      "0xzz",
      "0x" + "f".repeat(14),
      1,
      null,
      undefined,
      {},
      ["0x1"],
    ]) {
      expect(readQuantity(bad), String(bad)).toBeNull();
    }
  });
});

describe("waitForPayment", () => {
  it("waits for the payment to be mined and deep enough, then says confirmed", async () => {
    const c = clock();
    const { reader, looks } = chain([
      { receipt: null },
      { receipt: null },
      { receipt: mined(100), head: hex(100) },
      { receipt: mined(100), head: hex(102) },
      { receipt: mined(100), head: hex(100 + PAYMENT_CONFIRMATIONS - 1) },
      { receipt: mined(100), head: hex(100 + PAYMENT_CONFIRMATIONS) },
    ]);
    expect(await waitForPayment(reader, HASH, c)).toBe("confirmed");
    expect(looks()).toBe(6);
    expect(c.slept).toHaveLength(5);
  });

  it("asks for more depth than the API server's three, never less", () => {
    expect(PAYMENT_CONFIRMATIONS).toBeGreaterThan(3);
  });

  it("is confirmed at once when the payment is already deep", async () => {
    const c = clock();
    const { reader } = chain([{ receipt: mined(100), head: hex(500) }]);
    expect(await waitForPayment(reader, HASH, c)).toBe("confirmed");
    expect(c.slept).toEqual([]);
  });

  it("a payment the chain says failed is reverted, whatever its depth", async () => {
    for (const head of [hex(100), hex(500)]) {
      const { reader } = chain([{ receipt: mined(100, 0), head }]);
      expect(await waitForPayment(reader, HASH, clock())).toBe("reverted");
    }
  });

  it("gives up after the time limit without ever saying confirmed", async () => {
    const c = clock();
    const { reader, looks } = chain([{ receipt: null }]);
    expect(await waitForPayment(reader, HASH, { ...c, timeoutMs: 10_000, pollMs: 1_000 })).toBe(
      "timeout",
    );
    expect(looks()).toBe(11);
  });

  it("a mined payment that never gets deep enough is a timeout, not a pass", async () => {
    const c = clock();
    const { reader } = chain([{ receipt: mined(100), head: hex(101) }]);
    expect(await waitForPayment(reader, HASH, { ...c, timeoutMs: 5_000, pollMs: 1_000 })).toBe(
      "timeout",
    );
  });

  it("a provider that fails, or answers something unreadable, counts as not yet", async () => {
    const c = clock();
    const { reader } = chain([
      new Error("rpc down"),
      { receipt: "nonsense" },
      { receipt: { status: "ok", blockNumber: "soon" } },
      { receipt: mined(100), head: "latest" },
      { receipt: { status: hex(1) }, head: hex(900) },
      { receipt: mined(100), head: hex(99) },
      { receipt: mined(100), head: hex(200) },
    ]);
    expect(await waitForPayment(reader, HASH, c)).toBe("confirmed");
    expect(c.slept).toHaveLength(6);
  });

  it("a provider that leaves a request hanging does not hold the buyer for ever: the time limit still ends the wait", async () => {
    // Found in review: the limit was looked at only after each request had
    // answered, so one request that never answers held the page for good,
    // after the buyer had paid.
    for (const hangs of ["eth_getTransactionReceipt", "eth_blockNumber"]) {
      const c = clock();
      const waited: number[] = [];
      const reader: ChainReader = {
        request: ({ method }) =>
          method === hangs ? new Promise(() => {}) : Promise.resolve(mined(100)),
      };
      const result = await waitForPayment(reader, HASH, {
        ...c,
        timeoutMs: 10_000,
        pollMs: 1_000,
        readMs: 3_000,
        // A look that hangs is given up at once on this clock.
        giveUp: async (ms) => void waited.push(ms),
      });
      expect(result, hangs).toBe("timeout");
      // No single look is given longer than its own limit, or than what is left.
      expect(Math.max(...waited), hangs).toBeLessThanOrEqual(3_000);
      expect(waited.at(-1), hangs).toBeLessThanOrEqual(1_000);
    }
  });

  it("never rejects", async () => {
    const reader: ChainReader = {
      request: () => {
        throw new Error("thrown, not rejected");
      },
    };
    await expect(
      waitForPayment(reader, HASH, { ...clock(), timeoutMs: 2_000, pollMs: 1_000 }),
    ).resolves.toBe("timeout");
  });
});

describe("firstWithin", () => {
  it("hands back the answer when it comes in time, and null when it does not", async () => {
    const never = () => new Promise<void>(() => {});
    expect(await firstWithin(Promise.resolve("answer"), 1_000, never)).toBe("answer");
    expect(await firstWithin(new Promise(() => {}), 1_000, async () => {})).toBeNull();
    // A limit that has already run out is not a negative wait.
    const asked: number[] = [];
    await firstWithin(new Promise(() => {}), -5, async (ms) => void asked.push(ms));
    expect(asked).toEqual([0]);
  });

  it("passes a failure on as a failure", async () => {
    const never = () => new Promise<void>(() => {});
    await expect(firstWithin(Promise.reject(new Error("down")), 1_000, never)).rejects.toThrow(
      "down",
    );
  });
});

describe("settleWhenConfirmed", () => {
  const unconfirmed: SettleAnswer = { status: 422, data: { ok: false, code: PAYMENT_UNCONFIRMED } };
  const done: SettleAnswer = {
    status: 200,
    data: { ok: true, explorerUrl: "https://example.com" },
  };

  function asker(answers: SettleAnswer[]) {
    let n = 0;
    return {
      ask: async () => answers[Math.min(n++, answers.length - 1)]!,
      asked: () => n,
    };
  }

  it("returns the first answer when it is not 'not confirmed yet'", async () => {
    for (const answer of [
      done,
      { status: 409, data: { code: "LISTING_STALE" } },
      { status: 422, data: { ok: false, code: "PAYMENT_INVALID_TARGET" } },
      { status: 500, data: null },
    ] as SettleAnswer[]) {
      const a = asker([answer]);
      const c = clock();
      expect(await settleWhenConfirmed(a.ask, c)).toBe(answer);
      expect(a.asked()).toBe(1);
      expect(c.slept).toEqual([]);
    }
  });

  it("asks again while the answer is 'not confirmed yet', and returns the answer that follows", async () => {
    const a = asker([unconfirmed, unconfirmed, done]);
    const c = clock();
    expect(await settleWhenConfirmed(a.ask, c)).toBe(done);
    expect(a.asked()).toBe(3);
    expect(c.slept).toHaveLength(2);
  });

  it("stops after its tries and hands back the last answer", async () => {
    const a = asker([unconfirmed]);
    const answer = await settleWhenConfirmed(a.ask, { ...clock(), tries: 4 });
    expect(answer).toBe(unconfirmed);
    expect(a.asked()).toBe(4);
  });

  it("asks at least once, and does not repeat a request that threw: it may have gone through", async () => {
    const a = asker([done]);
    expect(await settleWhenConfirmed(a.ask, { ...clock(), tries: 0 })).toBe(done);
    let calls = 0;
    await expect(
      settleWhenConfirmed(async () => {
        calls += 1;
        throw new Error("network");
      }, clock()),
    ).rejects.toThrow("network");
    expect(calls).toBe(1);
  });
});

describe("the wallet purchase button", () => {
  const source = readFileSync(join(__dirname, "../../components/buy-button.tsx"), "utf8");
  // What is run, without the notes that explain it.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("sends the payment as a plain transfer: it never asks for the fee to be sponsored", () => {
    // The API server refuses a sponsored payment after the buyer has paid. Asking
    // for sponsorship again needs that server's rule changed first.
    expect(code).not.toMatch(/sponsor/i);
    expect(code).toMatch(
      /sendTransaction\(\s*\{ to: USDC_ADDRESS, data, value: 0, chainId: BASE_SEPOLIA \},\s*\{ address: buyerWallet \},?\s*\)/,
    );
  });

  it("does not wait without an end for the wallet's connection either", () => {
    expect(code).toMatch(
      /firstWithin\(\s*wallet\.getEthereumProvider\(\),\s*PAYMENT_READ_MS,?\s*\)/,
    );
  });

  it("waits for the payment before it asks for the item, and asks through the retry", () => {
    const wait = code.indexOf("waitForPayment(");
    const settle = code.indexOf("settleWhenConfirmed(");
    const post = code.indexOf('fetch("/api/buy"');
    expect(wait).toBeGreaterThan(0);
    expect(settle).toBeGreaterThan(wait);
    // The one request for the item is made inside the retry, nowhere else.
    expect(post).toBeGreaterThan(settle);
    expect(code.split('fetch("/api/buy"')).toHaveLength(2);
  });
});
