import "server-only";

/**
 * Do this server and the API server hold the SAME tag key? (RESET-23)
 *
 * This server checks every tap with its tag key. Once it calls the API server
 * with its narrow key it also sends the tap's own two values, and the API
 * server checks them again with ITS tag key. If that key were missing there,
 * or a different one, the API server would refuse every real tap and every
 * shopper would read "We couldn't finish the check".
 *
 * So the keep-warm run asks, every minute: it makes a tap with this server's
 * tag key, for a tag id no real tag has (seven zero bytes; a real tag's id
 * starts with its maker's byte), and sends it to
 * `POST {SERVICES_URL}/api/v1/tap-links/ready`. The API server answers whether
 * that tap's code passes there too. Nothing is written anywhere, and the
 * probe cannot be used as a tap: its tag is bound to no item.
 *
 *   same        both servers hold the same tag key
 *   different   the API server holds another one
 *   missing     the API server holds none
 *   unknown     no answer: this server has no tag key or no API key, the API
 *               server is from before this route, or the request failed
 *
 * Never rejects. The state is for the log and the keep-warm answer; it decides
 * nothing about any tap.
 */
import { getMasterKey } from "./resolve";
import { mintSunUrl } from "./sdm";
import { SERVICES_URL } from "./services";
import { tapLinkKey } from "./services-keys";

export type TagKeyState = "same" | "different" | "missing" | "unknown";

const PROBE_TIMEOUT_MS = 8_000;

/** A tag id no real tag has. */
const PROBE_UID = Buffer.alloc(7);

export function tagKeyProbeUrl(): string {
  return `${SERVICES_URL}/api/v1/tap-links/ready`;
}

/** Read the API server's answer strictly. Anything unexpected is "unknown". */
export function readTagKeyAnswer(body: unknown): TagKeyState {
  if (typeof body !== "object" || body === null) return "unknown";
  const { ok, tagKey } = body as { ok?: unknown; tagKey?: unknown };
  if (ok !== true) return "unknown";
  return tagKey === "same" || tagKey === "different" || tagKey === "missing" ? tagKey : "unknown";
}

export async function tagKeyState(): Promise<TagKeyState> {
  const tagKey = getMasterKey();
  const key = tapLinkKey()?.key;
  if (!tagKey || !key) return "unknown";
  try {
    const minted = new URL(mintSunUrl("https://probe.invalid/", tagKey, PROBE_UID, 0));
    const res = await fetch(tagKeyProbeUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        picc: minted.searchParams.get("picc"),
        cmac: minted.searchParams.get("cmac"),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (res.status !== 200) return "unknown";
    return readTagKeyAnswer(await res.json().catch(() => null));
  } catch {
    return "unknown";
  }
}
