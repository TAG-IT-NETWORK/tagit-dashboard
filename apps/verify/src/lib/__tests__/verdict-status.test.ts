import { describe, expect, it } from "vitest";

import {
  PHYSICAL_FRESH_SECONDS,
  isReleasedState,
  physicalStatusOf,
  recordStatusOf,
} from "@/lib/verdict-status";
import { isAuthenticState } from "@/lib/resolve";

/**
 * RESET-19 (SEC-RESET-002 finding F3): the two halves of the verdict, as pure
 * rules. The public item answer and the tap route both use these.
 */

describe("the record half: what the registry says", () => {
  it.each([
    [0, "NONE", "unknown"],
    [1, "MINTED", "unknown"],
    [2, "BOUND", "unknown"],
    [3, "ACTIVATED", "verified"],
    [4, "CLAIMED", "verified"],
    [5, "FLAGGED", "failed"],
    [6, "RECYCLED", "failed"],
    [7, "a state this code does not know", "unknown"],
    [255, "the largest state a byte can hold", "unknown"],
  ] as const)("state %i (%s) → %s", (state, _name, status) => {
    expect(recordStatusOf(state)).toBe(status);
  });

  it("released means ACTIVATED or CLAIMED, and nothing else", () => {
    const released = Array.from({ length: 256 }, (_, state) => state).filter(isReleasedState);
    expect(released).toEqual([3, 4]);
  });

  it("the old name answers the same rule: an item that is only minted or bound is not authentic", () => {
    for (let state = 0; state < 256; state++) {
      expect(isAuthenticState(state)).toBe(isReleasedState(state));
      expect(isAuthenticState(state)).toBe(recordStatusOf(state) === "verified");
    }
    expect(isAuthenticState(1)).toBe(false);
    expect(isAuthenticState(2)).toBe(false);
  });
});

describe("the physical half: was a real tap of the tag seen", () => {
  it("the window is 24 hours", () => {
    expect(PHYSICAL_FRESH_SECONDS).toBe(86_400);
  });

  it("no tag bound: unknown, whatever tap time is offered", () => {
    expect(physicalStatusOf({ chipBound: false, lastTapAgeSeconds: null })).toBe("unknown");
    expect(physicalStatusOf({ chipBound: false, lastTapAgeSeconds: 0 })).toBe("unknown");
    expect(physicalStatusOf({ chipBound: false, lastTapAgeSeconds: 60 })).toBe("unknown");
  });

  it("a tag bound and no tap time (never tapped, or the record could not be read): unknown", () => {
    expect(physicalStatusOf({ chipBound: true, lastTapAgeSeconds: null })).toBe("unknown");
  });

  it.each([
    [0, "verified"],
    [1, "verified"],
    [3_600, "verified"],
    [86_399, "verified"],
    [86_400, "verified"],
    [86_401, "stale"],
    [7 * 86_400, "stale"],
    [400 * 86_400, "stale"],
  ] as const)("a tag bound, last real tap %i seconds ago → %s", (age, status) => {
    expect(physicalStatusOf({ chipBound: true, lastTapAgeSeconds: age })).toBe(status);
  });

  it("is never 'failed': nothing is being checked without a tap", () => {
    for (const chipBound of [true, false]) {
      for (const age of [null, 0, 86_400, 86_401, 10 ** 9]) {
        expect(physicalStatusOf({ chipBound, lastTapAgeSeconds: age })).not.toBe("failed");
      }
    }
  });
});
