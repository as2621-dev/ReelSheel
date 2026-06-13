import type { Config } from "tailwindcss";

// Reason: Tailwind v4 is configured primarily via CSS (@theme in globals.css);
// the ReelSheel design tokens (colors, radii, shadows, fonts, keyframes) live there
// so utilities like `bg-accent` resolve. This file only scopes content globs;
// `theme.extend` stays empty to avoid a second, drifting source of token truth (Rule 7).
const tailwindConfig: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {},
  },
  plugins: [],
};

export default tailwindConfig;
