/**
 * Theme colours for code that needs a colour value rather than a class:
 * charts, inline styles, SVG (ADMIN-UX-2). Each follows the light/dark theme
 * because it reads the CSS variables from theme.css.
 */

export type Tone =
  | "muted-foreground"
  | "info"
  | "success"
  | "warning"
  | "destructive"
  | "highlight"
  | "brand";

/** The tone as a CSS colour, optionally see-through (alpha 0 to 1). */
export function tone(name: Tone, alpha?: number): string {
  return alpha === undefined ? `hsl(var(--${name}))` : `hsl(var(--${name}) / ${alpha})`;
}

/** Text that reads on a solid fill of the tone. */
export function toneText(name: Tone): string {
  return name === "muted-foreground" ? "hsl(var(--background))" : `hsl(var(--${name}-foreground))`;
}

/**
 * Lifecycle states (0 none … 6 recycled) to tones, matching StateBadge:
 * none and minted grey, bound blue, activated green, claimed purple, flagged
 * red, recycled orange.
 */
export const LIFECYCLE_TONE: Record<number, Tone> = {
  0: "muted-foreground",
  1: "muted-foreground",
  2: "info",
  3: "success",
  4: "highlight",
  5: "destructive",
  6: "warning",
};

export function lifecycleTone(state: number): Tone {
  return LIFECYCLE_TONE[state] ?? "muted-foreground";
}
