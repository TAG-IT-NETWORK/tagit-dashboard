/**
 * @tagit/auth has no test runner of its own, so its badge-list rule is tested
 * here, in the app that consumes the package.
 */
import { describe, expect, it } from "vitest";

import { holdsAnyBadge } from "@tagit/auth";

describe("holdsAnyBadge", () => {
  it("is yes when the wallet holds the first badge of the list", () => {
    expect(holdsAnyBadge([1], [1, 2, 3])).toBe(true);
  });

  it("is yes when the wallet holds only a later badge of the list", () => {
    expect(holdsAnyBadge([3], [1, 2, 3])).toBe(true);
    expect(holdsAnyBadge([2, 9], [1, 2, 3])).toBe(true);
  });

  it("is no when the wallet holds none of the list", () => {
    expect(holdsAnyBadge([4, 5], [1, 2, 3])).toBe(false);
    expect(holdsAnyBadge([], [1, 2, 3])).toBe(false);
  });

  it("is no for an empty list, whatever the wallet holds", () => {
    expect(holdsAnyBadge([0], [])).toBe(false);
    expect(holdsAnyBadge([0, 1, 2], [])).toBe(false);
    expect(holdsAnyBadge([], [])).toBe(false);
  });
});
