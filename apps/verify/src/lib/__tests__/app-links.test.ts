import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ANDROID_PACKAGE,
  APP_LINK_PATHS,
  IOS_APP_ID,
  androidFingerprints,
  appleAppSiteAssociation,
  assetLinks,
} from "../app-links";
import { GET as appleRoute } from "../../app/.well-known/apple-app-site-association/route";
import { GET as androidRoute } from "../../app/.well-known/assetlinks.json/route";

const PRINT = Array.from({ length: 32 }, (_, i) => (i + 16).toString(16).toUpperCase()).join(":");

afterEach(() => vi.unstubAllEnvs());

describe("the iPhone file", () => {
  it("names the TAG IT app and only the two tap paths, with the tag's two values", () => {
    expect(appleAppSiteAssociation()).toEqual({
      applinks: {
        details: [
          {
            appIDs: ["G65M6YDQN2.network.tagit.oracular"],
            components: [
              { "/": "/sun", "?": { picc: "?*", cmac: "?*" }, comment: "A tap on a TAG IT tag" },
              { "/": "/01/*", "?": { picc: "?*", cmac: "?*" }, comment: "A tap on a TAG IT tag" },
            ],
          },
        ],
      },
    });
    expect(IOS_APP_ID).toBe("G65M6YDQN2.network.tagit.oracular");
    expect(APP_LINK_PATHS).toEqual(["/sun", "/01/*"]);
  });

  it("opens no other part of this host in the app", () => {
    const paths = appleAppSiteAssociation().applinks.details.flatMap((d) =>
      d.components.map((c) => c["/"]),
    );
    for (const never of ["/", "/*", "*", "/asset/*", "/api/*", "/tag/*"])
      expect(paths).not.toContain(never);
    expect(JSON.stringify(appleAppSiteAssociation())).not.toMatch(
      /webcredentials|appclips|activitycontinuation/,
    );
  });

  it("is served as plain JSON with status 200 and no redirect", async () => {
    const res = appleRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("location")).toBeNull();
    expect(await res.json()).toEqual(appleAppSiteAssociation());
  });
});

describe("the Android file", () => {
  it("names the app's package and its certificate fingerprint", () => {
    expect(assetLinks(PRINT)).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "network.tagit.oracular",
          sha256_cert_fingerprints: [PRINT],
        },
      },
    ]);
    expect(ANDROID_PACKAGE).toBe("network.tagit.oracular");
  });

  it("takes several fingerprints, in either case, once each", () => {
    const other = PRINT.replace("10:", "FF:");
    expect(androidFingerprints(` ${PRINT.toLowerCase()} , ${other},${PRINT}`)).toEqual([
      PRINT,
      other,
    ]);
  });

  it.each([
    ["nothing", undefined],
    ["an empty value", ""],
    ["a short fingerprint", PRINT.slice(0, 50)],
    ["a fingerprint without colons", PRINT.replaceAll(":", "")],
    ["text", "todo: paste fingerprint here"],
    ["a script", '"}],"x":"<script>'],
  ])("publishes nothing for %s", (_name, setting) => {
    expect(androidFingerprints(setting)).toEqual([]);
    expect(assetLinks(setting)).toBeNull();
  });

  it("is 'not found' until a fingerprint is set, then plain JSON", async () => {
    vi.stubEnv("ANDROID_APP_CERT_SHA256", "");
    const missing = androidRoute();
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "not_configured" });

    vi.stubEnv("ANDROID_APP_CERT_SHA256", PRINT);
    const res = androidRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual(assetLinks(PRINT));
  });
});
