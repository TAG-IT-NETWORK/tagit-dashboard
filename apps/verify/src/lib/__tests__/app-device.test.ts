import { describe, expect, it } from "vitest";

import { APP_DEVICE_HEADER, appDeviceOf } from "../app-device";

const sending = (value?: string) =>
  new Headers(value === undefined ? {} : { [APP_DEVICE_HEADER]: value });

describe("the app's phone", () => {
  it("is the value tagit-services compares at a hand-off", () => {
    // Pinned in both repos (tagit-services src/lib/__tests__/app-device.test.ts).
    // If one side changes, every hand-off from the app is refused until the
    // other follows.
    expect(appDeviceOf(sending("1".repeat(64)))).toBe(
      "061994c08026e2dbdcdb052d34b629aa4fcb3e3b7f6f094d4c13d52537eac3b5",
    );
  });

  it("is never stored as it was sent", () => {
    const sent = "a".repeat(64);
    expect(appDeviceOf(sending(sent))).not.toBe(sent);
  });

  it.each([
    ["nothing", undefined],
    ["an empty value", ""],
    ["one character short", "a".repeat(63)],
    ["one character long", "a".repeat(65)],
    ["capitals", "A".repeat(64)],
    ["letters that are not hex", "g".repeat(64)],
    ["the web page's own kind of id", "A".repeat(22)],
    ["two values", `${"a".repeat(64)}, ${"b".repeat(64)}`],
  ])("is nobody for %s", (_what, value) => {
    expect(appDeviceOf(sending(value))).toBeNull();
  });
});
