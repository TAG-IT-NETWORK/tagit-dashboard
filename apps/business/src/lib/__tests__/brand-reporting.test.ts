import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ItemState } from "@/lib/brand-items";
import {
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  canReportItems,
  isReportable,
  parseReportAnswer,
  parseReportNote,
  parseReportReason,
  reasonWords,
  reportBody,
  reportDoneCode,
  reportDoneWords,
  reportProblem,
  type ReportResult,
} from "@/lib/brand-reporting";
import { reportBrandItem } from "@/lib/brand-services";
import { toBrandSession } from "@/lib/brand-session";

vi.mock("@/auth", () => ({ auth: vi.fn() }));

/** A brand reports one of its own items: lost, stolen or damaged. */

describe("who may report", () => {
  it("a Manager, and nobody else", () => {
    expect(canReportItems("admin")).toBe(true);
    expect(canReportItems("operator")).toBe(false);
    expect(canReportItems("viewer")).toBe(false);
    expect(canReportItems(null)).toBe(false);
  });
});

describe("which items show the control", () => {
  it("an item that has its tag and has not been sold", () => {
    const shown: ItemState[] = ["tagged", "ready", "for-sale"];
    const hidden: ItemState[] = [
      "being-made",
      "made",
      "with-customer",
      "flagged",
      "retired",
      "unknown",
    ];
    for (const state of shown) expect(isReportable(state), state).toBe(true);
    for (const state of hidden) expect(isReportable(state), state).toBe(false);
  });
});

describe("the reason", () => {
  it("is one of four, each with a plain word", () => {
    expect(REPORT_REASONS).toEqual(["lost", "stolen", "damaged", "other"]);
    expect(REPORT_REASONS.map(reasonWords)).toEqual(["Lost", "Stolen", "Damaged", "Other"]);
  });

  it("is read strictly", () => {
    for (const reason of REPORT_REASONS) expect(parseReportReason(reason)).toBe(reason);
    for (const value of [
      "",
      "Stolen",
      "recalled",
      " lost",
      "lost ",
      null,
      undefined,
      1,
      ["lost"],
      {},
    ]) {
      expect(parseReportReason(value), String(value)).toBeNull();
    }
  });
});

describe("the note", () => {
  it("is optional, trimmed, and at most 200 characters", () => {
    expect(parseReportNote(undefined)).toBe("");
    expect(parseReportNote(null)).toBe("");
    expect(parseReportNote("")).toBe("");
    expect(parseReportNote("   ")).toBe("");
    expect(parseReportNote("  Taken from the Miami store.  ")).toBe("Taken from the Miami store.");
    expect(parseReportNote("é".repeat(REPORT_NOTE_MAX))).toBe("é".repeat(REPORT_NOTE_MAX));
    expect(parseReportNote("x".repeat(REPORT_NOTE_MAX + 1))).toBeNull();
  });

  it("is refused, not cleaned up, when it is not plain text on one line", () => {
    const control = (code: number) => `a${String.fromCharCode(code)}b`;
    for (const code of [0, 9, 10, 13, 27, 127, 133, 159]) {
      expect(parseReportNote(control(code)), `code ${code}`).toBeNull();
    }
    for (const value of [5, true, {}, ["note"]])
      expect(parseReportNote(value), String(value)).toBeNull();
    // ordinary punctuation and other alphabets are fine
    expect(parseReportNote("Box 3 — “fragile”, übergeben am 5.12.")).toBe(
      "Box 3 — “fragile”, übergeben am 5.12.",
    );
  });
});

describe("what is sent", () => {
  it("is the reason, and the note only when there is one", () => {
    expect(reportBody("stolen", "")).toEqual({ reason: "stolen" });
    expect(reportBody("lost", "Left on the train")).toEqual({
      reason: "lost",
      note: "Left on the train",
    });
    expect(Object.keys(reportBody("other", "x")).sort()).toEqual(["note", "reason"]);
  });
});

describe("parseReportAnswer", () => {
  const done = (extra: Record<string, unknown> = {}) => ({
    ok: true,
    tokenId: "1048",
    reported: true,
    alreadyReported: false,
    takenOffSale: false,
    ...extra,
  });

  it("is done only when the answer names this item and says it was reported", () => {
    const plain = { kind: "done", takenOffSale: false, stillOnSale: false };
    expect(parseReportAnswer(200, done(), "1048")).toEqual(plain);
    expect(parseReportAnswer(200, done({ takenOffSale: true }), "1048")).toEqual({
      ...plain,
      takenOffSale: true,
    });
    expect(parseReportAnswer(200, done({ stillOnSale: true }), "1048")).toEqual({
      ...plain,
      stillOnSale: true,
    });
    // both only for a real true
    expect(parseReportAnswer(200, done({ takenOffSale: "yes", stillOnSale: 1 }), "1048")).toEqual(
      plain,
    );
    // Anything else under a 200 is an answer we cannot read: the item may be
    // reported or not, so it is never called "failed, nothing changed".
    for (const body of [
      done({ tokenId: "1049" }),
      done({ tokenId: 1048 }),
      done({ ok: false }),
      done({ reported: "true" }),
      done({ reported: true, alreadyReported: true }),
      done({ reported: false, alreadyReported: false }),
      {},
      null,
      "ok",
      [done()],
    ]) {
      expect(parseReportAnswer(200, body, "1048"), JSON.stringify(body)).toEqual({
        kind: "unknown",
      });
    }
    expect(parseReportAnswer(201, done(), "1048")).toEqual({ kind: "unknown" });
  });

  it("knows 'already reported'", () => {
    expect(
      parseReportAnswer(200, done({ reported: false, alreadyReported: true }), "1048"),
    ).toEqual({ kind: "already" });
  });

  it("reads the refusals it knows", () => {
    const read = (status: number, error: string) => parseReportAnswer(status, { error }, "1");
    expect(read(409, "ITEM_NOT_HELD_BY_BRAND")).toEqual({ kind: "with-customer" });
    expect(read(409, "ITEM_NOT_TAGGED")).toEqual({ kind: "not-tagged" });
    expect(read(409, "ITEM_RETIRED")).toEqual({ kind: "retired" });
    expect(read(409, "ITEM_NOT_REPORTABLE")).toEqual({ kind: "changed" });
    expect(read(409, "BRAND_MINT_WALLET_MISSING")).toEqual({ kind: "not-set-up" });
    expect(read(429, "BRAND_REPORT_LIMIT")).toEqual({ kind: "limit" });
    expect(read(403, "BRAND_REPORT_OFF")).toEqual({ kind: "off" });
    expect(read(503, "REPORT_NOT_CONFIGURED")).toEqual({ kind: "off" });
    expect(read(403, "BRAND_REPORT_MANAGERS_ONLY")).toEqual({ kind: "not-manager" });
    expect(read(404, "NOT_FOUND")).toEqual({ kind: "gone" });
  });

  it("calls it 'failed, nothing changed' only when the API stopped before it sent anything", () => {
    const read = (status: number, error?: string) =>
      parseReportAnswer(status, error ? { error } : null, "1");
    // The request itself was refused, or the registry could not even be read.
    for (const [status, error] of [
      [400, "VALIDATION_ERROR"],
      [401, "UNAUTHORIZED"],
      [403, "BRAND_APP_ROUTE_FORBIDDEN"],
      [409, "SOMETHING_NEW"],
      [429, "RATE_LIMITED"],
      [502, "REGISTRY_UNAVAILABLE"],
      // The registry said a clear no before anything was sent.
      [502, "REPORT_FAILED"],
      // The API was busy with the brand's other reports and never started this one.
      [503, "REPORT_BUSY"],
      // a known code under the wrong status is not that refusal, but still a refusal
      [403, "ITEM_NOT_HELD_BY_BRAND"],
      [409, "BRAND_REPORT_LIMIT"],
    ] as const) {
      expect(read(status, error), `${status} ${error}`).toEqual({ kind: "failed" });
    }
    expect(read(400)).toEqual({ kind: "failed" });
  });

  it("says 'we do not know' whenever the item may have been reported all the same", () => {
    const read = (status: number, error?: string) =>
      parseReportAnswer(status, error ? { error } : null, "1");
    for (const [status, error] of [
      // The API's own word for "the report may have gone through".
      [502, "REPORT_NOT_CONFIRMED"],
      // a "nothing was sent" code under another status is not the one we know
      [500, "REPORT_FAILED"],
      [500, "INTERNAL_ERROR"],
      [502, "BAD_GATEWAY"],
      [503, "SERVICE_UNAVAILABLE"],
      // "busy" under another status is not the one we know
      [502, "REPORT_BUSY"],
      [500, "REPORT_BUSY"],
      [504, "GATEWAY_TIMEOUT"],
      // a "registry unavailable" under another status is not the one we know
      [500, "REGISTRY_UNAVAILABLE"],
      [502, "REPORT_NOT_CONFIGURED"],
    ] as const) {
      expect(read(status, error), `${status} ${error}`).toEqual({ kind: "unknown" });
    }
    for (const status of [500, 502, 504, 0, 302, 204]) {
      expect(read(status), String(status)).toEqual({ kind: "unknown" });
    }
  });
});

describe("the words", () => {
  const refusals: Array<Exclude<ReportResult, { kind: "done" } | { kind: "already" }>> = [
    { kind: "with-customer" },
    { kind: "not-tagged" },
    { kind: "retired" },
    { kind: "changed" },
    { kind: "limit" },
    { kind: "off" },
    { kind: "not-manager" },
    { kind: "not-set-up" },
    { kind: "gone" },
    { kind: "failed" },
    { kind: "unknown" },
  ];

  it("say why in a sentence, each one different, and never a technical word", () => {
    const said = refusals.map(reportProblem);
    expect(new Set(said).size).toBe(refusals.length);
    for (const sentence of said) {
      expect(sentence.length).toBeGreaterThan(20);
      expect(sentence).not.toMatch(
        /token|wallet|chain|registry|flag|relayer|api|403|409|429|\bid\b/i,
      );
    }
  });

  it("say that nothing was changed whenever nothing was", () => {
    for (const result of refusals) {
      if (result.kind === "changed" || result.kind === "gone" || result.kind === "unknown")
        continue;
      expect(reportProblem(result), result.kind).toContain("Nothing was changed.");
    }
  });

  it("never say 'nothing was changed' when that is not known, and say what to do instead", () => {
    const words = reportProblem({ kind: "unknown" });
    expect(words).not.toMatch(/nothing was changed/i);
    expect(words).toMatch(/could not confirm/);
    expect(words).toMatch(/look at the item before you try again/);
  });

  it("tell a customer-owned item apart, and say who can report it instead", () => {
    expect(reportProblem({ kind: "with-customer" })).toMatch(/customer has this item/);
    expect(reportProblem({ kind: "with-customer" })).toMatch(/owner can report it/);
  });

  it("leave one of four fixed words in the address bar, and read only those back", () => {
    const done = (takenOffSale: boolean, stillOnSale = false) =>
      ({ kind: "done", takenOffSale, stillOnSale }) as const;
    expect(reportDoneCode(done(false))).toBe("reported");
    expect(reportDoneCode(done(true))).toBe("reported-off-sale");
    expect(reportDoneCode(done(false, true))).toBe("reported-still-on-sale");
    expect(reportDoneCode({ kind: "already" })).toBe("reported-already");
    // The one outcome somebody still has to act on says what, and who to tell.
    expect(reportDoneWords("reported-still-on-sale")).toMatch(/^Reported\./);
    expect(reportDoneWords("reported-still-on-sale")).toMatch(/could not be taken off sale/);
    expect(reportDoneWords("reported-still-on-sale")).toMatch(/tell TAG IT/);
    expect(reportDoneWords("reported")).toMatch(/^Reported\./);
    expect(reportDoneWords("reported-off-sale")).toMatch(/taken off sale/);
    expect(reportDoneWords("reported-already")).toMatch(/already reported/);
    for (const value of [
      "",
      "Reported",
      "reported ",
      "list",
      "<b>reported</b>",
      null,
      undefined,
      5,
      ["reported"],
    ]) {
      expect(reportDoneWords(value), String(value)).toBeNull();
    }
  });
});

describe("the call to tagit-services", () => {
  const manager = toBrandSession({ email: "jane@acme.com", role: "admin", businessId: "acme" })!;
  const fetchMock = vi.fn();
  const answer = (status: number, body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("SERVICES_API_KEY", "test-key");
    vi.stubEnv("SERVICES_URL", "https://services.test/");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("posts the reason and the note for that one item, as the signed-in person of the brand", async () => {
    fetchMock.mockReturnValue(
      answer(200, {
        ok: true,
        tokenId: "1048",
        reported: true,
        alreadyReported: false,
        takenOffSale: true,
      }),
    );
    expect(await reportBrandItem(manager, "1048", "stolen", "Miami store")).toEqual({
      kind: "done",
      takenOffSale: true,
      stillOnSale: false,
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://services.test/api/v1/admin/items/1048/report");
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"reason":"stolen","note":"Miami store"}');
    const headers = init.headers as Record<string, string>;
    expect(headers["x-business-id"]).toBe("acme");
    expect(headers["x-actor"]).toBe("jane@acme.com");
    expect(headers.authorization).toBe("Bearer test-key");
  });

  it("sends no note when there is none, and nothing but the reason", async () => {
    fetchMock.mockReturnValue(
      answer(200, {
        ok: true,
        tokenId: "7",
        reported: true,
        alreadyReported: false,
        takenOffSale: false,
      }),
    );
    await reportBrandItem(manager, "7", "lost", "");
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].body).toBe('{"reason":"lost"}');
  });

  it("sends nothing at all for an item number, a reason or a note that was not checked", async () => {
    for (const [item, reason, note] of [
      ["7/../8", "lost", ""],
      ["abc", "lost", ""],
      ["", "lost", ""],
      ["7", "recalled", ""],
      ["7", "Lost", ""],
      ["7", "lost", "x".repeat(201)],
      ["7", "lost", "two\nlines"],
      ["7", "lost", "  not trimmed  "],
    ] as const) {
      expect(
        await reportBrandItem(manager, item, reason as never, note),
        `${item}|${reason}`,
      ).toEqual({ kind: "failed" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("turns a refusal into its kind", async () => {
    fetchMock.mockReturnValue(answer(409, { error: "ITEM_NOT_HELD_BY_BRAND", message: "x" }));
    expect(await reportBrandItem(manager, "7", "stolen", "")).toEqual({ kind: "with-customer" });
    fetchMock.mockReturnValue(answer(429, { error: "BRAND_REPORT_LIMIT" }));
    expect(await reportBrandItem(manager, "7", "stolen", "")).toEqual({ kind: "limit" });
  });

  it("does not claim to know what happened when no answer came back", async () => {
    // Cut off, timed out, or an answer that is not what was asked for: the
    // request did go out, and the item may be reported.
    fetchMock.mockRejectedValue(new Error("down"));
    expect(await reportBrandItem(manager, "7", "stolen", "")).toEqual({ kind: "unknown" });
    fetchMock.mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));
    expect(await reportBrandItem(manager, "7", "stolen", "")).toEqual({ kind: "unknown" });
    fetchMock.mockReturnValue(
      Promise.resolve(new Response("<html>bad gateway</html>", { status: 502 })),
    );
    expect(await reportBrandItem(manager, "7", "stolen", "")).toEqual({ kind: "unknown" });
    fetchMock.mockReturnValue(Promise.resolve(new Response("not json", { status: 200 })));
    expect(await reportBrandItem(manager, "7", "stolen", "")).toEqual({ kind: "unknown" });
  });

  it("waits longer for a report than for a read, within the cap", async () => {
    const { REPORT_TIMEOUT_MS, callTimeout } = await import("@/lib/brand-services");
    expect(REPORT_TIMEOUT_MS).toBe(25_000);
    expect(callTimeout(undefined)).toBe(10_000);
    expect(callTimeout(REPORT_TIMEOUT_MS)).toBe(25_000);
    expect(callTimeout(120_000)).toBe(30_000);
    for (const odd of [0, -5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(callTimeout(odd)).toBe(10_000);
    expect(callTimeout(200)).toBe(1_000);
    // …and the report call really asks for it.
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockReturnValue(
      answer(200, {
        ok: true,
        tokenId: "7",
        reported: true,
        alreadyReported: false,
        takenOffSale: false,
      }),
    );
    await reportBrandItem(manager, "7", "lost", "");
    expect(timeout).toHaveBeenCalledWith(25_000);
    timeout.mockRestore();
  });
});
