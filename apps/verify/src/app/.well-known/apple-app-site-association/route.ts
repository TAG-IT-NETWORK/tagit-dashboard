import { APP_LINK_HEADERS, appleAppSiteAssociation } from "@/lib/app-links";

export const dynamic = "force-static";

/** iPhones read this to learn that the TAG IT app may open this host's tap links (TAP-T12). */
export function GET(): Response {
  return new Response(JSON.stringify(appleAppSiteAssociation()), {
    status: 200,
    headers: APP_LINK_HEADERS,
  });
}
