/**
 * Product search from the top bar. Only the words a product name can hold are
 * kept, so nothing odd reaches the page or the address bar.
 */

/** The words a search may use: letters, digits, spaces and a few marks; at most 80. */
export function searchTerm(raw: unknown): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return "";
  return value
    .replace(/[^\p{L}\p{N} .'&-]/gu, "")
    .trim()
    .slice(0, 80);
}
