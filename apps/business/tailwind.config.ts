import type { Config } from "tailwindcss";

import preset from "../../packages/ui/tailwind.preset";

// Colours, radius and dark mode come from the shared preset (ADMIN-UX-2), so
// the brand app and the staff console use the same tokens
// (packages/ui/src/theme.css).
const config: Config = {
  presets: [preset as Config],
  content: ["./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  plugins: [],
};

export default config;
