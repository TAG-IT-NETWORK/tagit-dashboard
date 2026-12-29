import { describe, expect, it } from "vitest";

import {
  approveAnswer,
  parseClearRequest,
  parseClearRequests,
  reasonLabel,
  reportLabel,
  warningFor,
} from "../clear-requests";

const row = {
  id: "3",
  tokenId: "47",
  itemName: "Field Jacket",
  reason: "found-it",
  tappedAt: "2026-12-29T12:00:00.000Z",
  createdAt: "2026-12-29T12:01:00.000Z",
  report: { kind: "lost", at: "2026-12-28T09:00:00.000Z" },
  needsCustomerCheck: false,
  status: "open",
  decision: null,
};

describe("reading a request", () => {
  it("keeps what the server sent", () => expect(parseClearRequest(row)).toEqual(row));

  it("the warning is off only when the server says so in as many words", () => {
    for (const value of [undefined, null, "false", 0, true]) {
      expect(parseClearRequest({ ...row, needsCustomerCheck: value })?.needsCustomerCheck).toBe(
        true,
      );
    }
  });

  it("one row that cannot be read makes the list unreadable: staff must not miss it", () => {
    expect(parseClearRequests({ requests: [row] })).toHaveLength(1);
    expect(parseClearRequests({ requests: [] })).toEqual([]);
    for (const bad of [{ ...row, status: "maybe" }, { ...row, id: 3 }, null]) {
      expect(parseClearRequests({ requests: [row, bad] })).toBeNull();
    }
    for (const bad of [null, {}, { requests: "no" }]) expect(parseClearRequests(bad)).toBeNull();
  });
});

describe("the words", () => {
  it("names the three reasons and the kinds of report", () => {
    expect(["found-it", "got-it-back", "reported-by-mistake"].map(reasonLabel)).toEqual([
      "Found it",
      "Got it back",
      "Reported by mistake",
    ]);
    expect(["lost", "stolen", null].map(reportLabel)).toEqual([
      "Lost",
      "Stolen",
      "No reason on record",
    ]);
  });

  it("warns for a theft and for an unknown reason, and says who may not be the owner", () => {
    expect(
      warningFor({ needsCustomerCheck: false, report: { kind: "lost", at: null } }),
    ).toBeNull();
    const stolen = warningFor({ needsCustomerCheck: true, report: { kind: "stolen", at: null } });
    expect(stolen).toMatch(
      /reported stolen.*may not be the rightful owner.*your own customer, through your own channel/,
    );
    expect(warningFor({ needsCustomerCheck: true, report: { kind: null, at: null } })).toMatch(
      /no record of why/,
    );
    expect(warningFor({ needsCustomerCheck: true, report: { kind: "other", at: null } })).toMatch(
      /does not say plainly why/,
    );
  });

  it("an approve that may have gone through is never called a no", () => {
    expect(approveAnswer(true, 200, { ok: true, resolved: true }).text).toMatch(/cleared/);
    expect(
      approveAnswer(true, 200, { ok: true, resolved: false, approvals: 1, quorum: 2 }).text,
    ).toMatch(/Approval 1 of 2.*second approver/);
    for (const [status, body] of [
      [502, { ok: false, error: "This operation was aborted" }],
      [500, null],
      [0, null],
    ] as const) {
      const answer = approveAnswer(false, status, body);
      expect(answer.tone).toBe("bad");
      expect(answer.text).toMatch(
        /Check the approvals on this page before you press Approve again/,
      );
    }
    expect(
      approveAnswer(false, 409, {
        error: "CONFIRM_CUSTOMER_FIRST",
        message: "Confirm with your customer",
      }),
    ).toEqual({
      tone: "bad",
      text: "Confirm with your customer",
    });
  });
});
