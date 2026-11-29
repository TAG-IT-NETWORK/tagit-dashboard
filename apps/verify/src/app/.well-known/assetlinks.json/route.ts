import { APP_LINK_HEADERS, assetLinks } from "@/lib/app-links";

export const dynamic = "force-dynamic";

/**
 * Android phones read this to learn that the TAG IT app may open this host's
 * tap links (TAP-T12). It needs the app's signing certificate fingerprint in
 * ANDROID_APP_CERT_SHA256; until that is set there is nothing true to say,
 * and the answer is "not found".
 */
export function GET(): Response {
  const body = assetLinks(process.env.ANDROID_APP_CERT_SHA256);
  if (body === null) {
    return new Response(JSON.stringify({ error: "not_configured" }), {
      status: 404,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }
  return new Response(JSON.stringify(body), { status: 200, headers: APP_LINK_HEADERS });
}
