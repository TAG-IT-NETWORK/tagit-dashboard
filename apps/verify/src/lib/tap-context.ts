import "server-only";

/**
 * The coarse context of a tap, for the brand's numbers (TAP-T18 follow-up).
 *
 * Everything is REDUCED here, on this server, before anything is sent on:
 *
 *   region, city   as our host works them out for the request
 *   os, browser    two words from a fixed list. The browser's own signature
 *                  (its User-Agent) is read here and goes no further.
 *   localHour,     the shopper's own hour (0-23) and weekday (0 = Sunday),
 *   localDow       worked out from the host's time zone for the request. The
 *                  time zone itself goes no further.
 *
 * The IP address these are derived from is never read here. A value that is
 * missing or odd is simply left out; a tap never depends on any of them.
 */
export type TapOs = "ios" | "android" | "other";
export type TapBrowser = "safari" | "chrome" | "samsung" | "firefox" | "edge" | "app" | "other";

export interface TapContext {
  region?: string;
  city?: string;
  os?: TapOs;
  browser?: TapBrowser;
  localHour?: number;
  localDow?: number;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function regionOf(value: string | null): string | undefined {
  const code = value?.trim().toUpperCase() ?? "";
  return /^[A-Z0-9]{1,3}$/.test(code) ? code : undefined;
}

/** The host sends the city percent-encoded ("S%C3%A3o%20Paulo"). */
function cityOf(value: string | null): string | undefined {
  if (!value || value.length > 300) return undefined;
  let name: string;
  try {
    name = decodeURIComponent(value);
  } catch {
    return undefined;
  }
  name = name.normalize("NFC").replace(/\s+/g, " ").trim();
  return /^[\p{L}\p{M}][\p{L}\p{M} .'’()\-]{0,59}$/u.test(name) ? name : undefined;
}

/** Two words for the phone. Order matters: many browsers also say "Safari" or "Chrome". */
export function phoneOf(userAgent: string | null): { os: TapOs; browser: TapBrowser } | undefined {
  if (!userAgent || userAgent.length > 1000) return undefined;
  const ua = userAgent;
  // The TAG IT app asks through the phone's own network library, not a browser.
  if (/CFNetwork\//.test(ua)) return { os: "ios", browser: "app" };
  if (/okhttp\//i.test(ua)) return { os: "android", browser: "app" };
  const os: TapOs = /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "other";
  const browser: TapBrowser = /SamsungBrowser\//.test(ua)
    ? "samsung"
    : /EdgiOS\/|EdgA\/|Edg\//.test(ua)
      ? "edge"
      : /FxiOS\/|Firefox\//.test(ua)
        ? "firefox"
        : /CriOS\/|Chrome\//.test(ua)
          ? "chrome"
          : /Safari\//.test(ua)
            ? "safari"
            : "other";
  return { os, browser };
}

/** The hour and weekday it is, right now, in this time zone. */
export function localTimeOf(
  timeZone: string | null,
  now: Date = new Date(),
): { localHour: number; localDow: number } | undefined {
  if (!timeZone || timeZone.length > 64 || !/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(timeZone)) {
    return undefined;
  }
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === "hour")?.value);
    const dow = WEEKDAYS.indexOf(parts.find((p) => p.type === "weekday")?.value ?? "");
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || dow < 0) return undefined;
    return { localHour: hour, localDow: dow };
  } catch {
    return undefined;
  }
}

/** The context of this request, or undefined when nothing of it is known. */
export function tapContextOf(
  headers: Pick<Headers, "get">,
  now: Date = new Date(),
): TapContext | undefined {
  const context: TapContext = {
    region: regionOf(headers.get("x-vercel-ip-country-region")),
    city: cityOf(headers.get("x-vercel-ip-city")),
    ...phoneOf(headers.get("user-agent")),
    ...localTimeOf(headers.get("x-vercel-ip-timezone"), now),
  };
  for (const key of Object.keys(context) as Array<keyof TapContext>) {
    if (context[key] === undefined) delete context[key];
  }
  return Object.keys(context).length > 0 ? context : undefined;
}
