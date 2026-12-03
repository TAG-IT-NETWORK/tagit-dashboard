import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { tapLinkKey, tapPageKey } from "../services-keys";

/**
 * RESET-23 (finding F4): which key this server calls the API server with.
 * A narrow key when one is set; the old key only until then.
 */

const NAMES = [
  "SERVICES_API_KEY",
  "TAP_LINK_API_KEY",
  "TAP_PAGE_API_KEY",
  "RELAYER_API_KEY",
] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const name of NAMES) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
});

afterEach(() => {
  for (const name of NAMES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

describe("no key at all", () => {
  it("there is nothing to call with", () => {
    expect(tapLinkKey()).toBeNull();
    expect(tapPageKey()).toBeNull();
  });

  it("an empty or blank setting is not a key", () => {
    process.env.SERVICES_API_KEY = "";
    process.env.TAP_LINK_API_KEY = "   ";
    process.env.TAP_PAGE_API_KEY = "\n";
    expect(tapLinkKey()).toBeNull();
    expect(tapPageKey()).toBeNull();
  });
});

describe("before the switch: only the old key is set", () => {
  beforeEach(() => {
    process.env.SERVICES_API_KEY = "old-key";
  });

  it("both calls use it, and it is not narrow", () => {
    expect(tapLinkKey()).toEqual({ key: "old-key", narrow: false });
    expect(tapPageKey()).toEqual({ key: "old-key", narrow: false });
  });
});

describe("after the switch: the narrow keys are set", () => {
  beforeEach(() => {
    process.env.SERVICES_API_KEY = "old-key";
    process.env.TAP_LINK_API_KEY = " tap-link-key ";
    process.env.TAP_PAGE_API_KEY = "tap-page-key";
  });

  it("each call uses its own narrow key, trimmed, and never the old one", () => {
    expect(tapLinkKey()).toEqual({ key: "tap-link-key", narrow: true });
    expect(tapPageKey()).toEqual({ key: "tap-page-key", narrow: true });
  });

  it("the two are independent: one can be switched before the other", () => {
    delete process.env.TAP_PAGE_API_KEY;
    expect(tapLinkKey()).toEqual({ key: "tap-link-key", narrow: true });
    expect(tapPageKey()).toEqual({ key: "old-key", narrow: false });
  });

  it("they still work once the old key has been removed from this host", () => {
    delete process.env.SERVICES_API_KEY;
    expect(tapLinkKey()).toEqual({ key: "tap-link-key", narrow: true });
    expect(tapPageKey()).toEqual({ key: "tap-page-key", narrow: true });
  });

  it("one key is never used for the other's routes", () => {
    delete process.env.SERVICES_API_KEY;
    delete process.env.TAP_PAGE_API_KEY;
    expect(tapPageKey()).toBeNull();
    process.env.TAP_PAGE_API_KEY = "tap-page-key";
    delete process.env.TAP_LINK_API_KEY;
    expect(tapLinkKey()).toBeNull();
  });
});
