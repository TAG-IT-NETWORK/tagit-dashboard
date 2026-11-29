/**
 * The two files that let a tap open the TAG IT app when it is installed
 * (TAP-T12). PURE: unit-tested.
 *
 *   /.well-known/apple-app-site-association   read by iPhones
 *   /.well-known/assetlinks.json              read by Android phones
 *
 * Both say the same thing: "the app with this identity may open the TAP
 * links of this host". Only the two tap paths are named, and on iPhone only
 * when the link carries the tag's two values. The record page, the checkout
 * and every other address on this host keep opening in the browser, and a
 * phone without the app is not affected at all.
 *
 * Nothing here is secret: an app's team id, bundle id, package name and
 * certificate fingerprint are public by design.
 */

/** Apple team id + bundle id of the TAG IT app. */
export const IOS_APP_ID = "G65M6YDQN2.network.tagit.oracular";
export const ANDROID_PACKAGE = "network.tagit.oracular";

/** The only paths that open the app. Keep in step with the app's own list. */
export const APP_LINK_PATHS = ["/sun", "/01/*"] as const;

export function appleAppSiteAssociation() {
  return {
    applinks: {
      details: [
        {
          appIDs: [IOS_APP_ID],
          components: APP_LINK_PATHS.map((path) => ({
            "/": path,
            // Only a real tap link: both of the tag's values must be present.
            "?": { picc: "?*", cmac: "?*" },
            comment: "A tap on a TAG IT tag",
          })),
        },
      ],
    },
  };
}

/** "AA:BB:…" — 32 bytes as upper-case hex pairs, the form Android expects. */
const FINGERPRINT_RE = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/**
 * The certificate fingerprints the Android app is signed with, from the
 * ANDROID_APP_CERT_SHA256 setting (one, or several separated by commas).
 * A value that is not a fingerprint is dropped.
 */
export function androidFingerprints(setting: string | undefined): string[] {
  if (!setting) return [];
  const seen = new Set<string>();
  for (const part of setting.split(",")) {
    const value = part.trim().toUpperCase();
    if (FINGERPRINT_RE.test(value)) seen.add(value);
  }
  return [...seen].slice(0, 5);
}

/**
 * The Android file, or null when no fingerprint is set. With no fingerprint
 * there is nothing true to publish, so the route answers "not found" and
 * Android keeps opening taps in the browser.
 */
export function assetLinks(setting: string | undefined) {
  const fingerprints = androidFingerprints(setting);
  if (fingerprints.length === 0) return null;
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

/** Both files: plain JSON, cacheable for an hour, never transformed. */
export const APP_LINK_HEADERS = {
  "content-type": "application/json",
  "cache-control": "public, max-age=3600",
  "x-content-type-options": "nosniff",
} as const;
