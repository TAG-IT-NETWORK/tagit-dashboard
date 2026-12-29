import "server-only";

import { createHash } from "node:crypto";

/**
 * The phone that checks a tap in the TAG IT app (SEC-RESET-002 section 11,
 * flow A, finding G1).
 *
 * The app makes a random id the first time it runs, keeps it on the phone,
 * and sends only its SHA-256, in this header, with the check. It is told to
 * the one-time link store in the field the web page's cookie fills, so that a
 * tap in the app and a tap on the page live in one store under one rule. That
 * is what lets the app open the brand's own page ("Start a return") for ten
 * minutes after a tap, on that phone and no other.
 *
 * What is stored is this value hashed once more under the app's own label.
 * The web page's cookie is never stored, only its hash, so nothing read out
 * of the store can be presented as a phone. The app sends its hash directly,
 * so storing it as sent would break that; and without the label a web phone's
 * stored value could be sent here as an app's.
 *
 * tagit-services src/lib/app-device.ts does the same at the hand-off. The two
 * must agree byte for byte; both pin one value in their tests.
 *
 * Read by /api/verify ONLY, the route the app calls. The web pages keep to
 * their cookie: a header is the caller's own word, and a page has no use for
 * it. A browser on another site cannot send it here either: a header of our
 * own needs a permission this route never gives.
 */
export const APP_DEVICE_HEADER = "x-tagit-app-device";

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** The app's phone as the link store knows it, or null when none was sent. */
export function appDeviceOf(headers: Pick<Headers, "get">): string | null {
  const sent = headers.get(APP_DEVICE_HEADER);
  if (sent === null || !SHA256_HEX.test(sent)) return null;
  return createHash("sha256").update(`tagit-app-device-v1\n${sent}`).digest("hex");
}
