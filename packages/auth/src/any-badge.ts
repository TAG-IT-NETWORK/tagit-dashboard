/**
 * Does a wallet hold at least one of the badges a screen asks for?
 *
 * `held` is every badge id the wallet holds; `wanted` is the list the screen
 * accepts. An empty `wanted` list is never a yes: a guard that names no badge
 * lets nobody in.
 */
export function holdsAnyBadge(held: readonly number[], wanted: readonly number[]): boolean {
  if (wanted.length === 0) return false;
  const have = new Set(held);
  return wanted.some((id) => have.has(id));
}
