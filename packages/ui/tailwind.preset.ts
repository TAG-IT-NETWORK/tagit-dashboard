import type { Config } from "tailwindcss";

/**
 * Shared Tailwind preset (ADMIN-UX-2): the colour names for the tokens in
 * src/theme.css, used by the brand app and the staff console. Apps add their
 * own `content` globs and anything app-specific on top.
 */
const token = (name: string) => `hsl(var(--${name}))`;
const pair = (name: string) => ({
  DEFAULT: token(name),
  foreground: token(`${name}-foreground`),
});

const preset: Partial<Config> = {
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        border: token("border"),
        input: token("input"),
        ring: token("ring"),
        background: token("background"),
        foreground: token("foreground"),
        primary: pair("primary"),
        secondary: pair("secondary"),
        destructive: pair("destructive"),
        muted: pair("muted"),
        accent: pair("accent"),
        card: pair("card"),
        popover: pair("popover"),
        success: pair("success"),
        warning: pair("warning"),
        info: pair("info"),
        highlight: pair("highlight"),
        brand: { ...pair("brand"), soft: token("brand-soft") },
        sidebar: token("sidebar"),
        plate: { DEFAULT: token("plate"), shade: token("plate-shade") },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
    },
  },
};

export default preset;
