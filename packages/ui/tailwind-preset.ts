import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";
import plugin from "tailwindcss/plugin";

/**
 * Shared Tsumi design tokens, same neutral scale as the admin console plus one
 * brand accent. Tokens are a Tailwind plugin (not a CSS file) so every app gets
 * them through its own Tailwind build. Apps add their own `content` globs,
 * including this package's src.
 */
const light = {
  "--background": "0 0% 100%",
  "--foreground": "240 10% 3.9%",
  "--card": "0 0% 100%",
  "--card-foreground": "240 10% 3.9%",
  "--popover": "0 0% 100%",
  "--popover-foreground": "240 10% 3.9%",
  "--primary": "240 5.9% 10%",
  "--primary-foreground": "0 0% 98%",
  "--secondary": "240 4.8% 95.9%",
  "--secondary-foreground": "240 5.9% 10%",
  "--muted": "240 4.8% 95.9%",
  "--muted-foreground": "240 3.8% 46.1%",
  "--accent": "240 4.8% 95.9%",
  "--accent-foreground": "240 5.9% 10%",
  "--destructive": "0 72% 45%",
  "--destructive-foreground": "0 0% 98%",
  "--border": "240 5.9% 90%",
  "--input": "240 5.9% 90%",
  "--ring": "240 5.9% 10%",
  "--brand": "152 76% 30%",
  "--brand-foreground": "0 0% 100%",
  "--radius": "0.75rem",
};

const dark = {
  "--background": "0 0% 8%",
  "--foreground": "0 0% 96%",
  "--card": "0 0% 12%",
  "--card-foreground": "0 0% 96%",
  "--popover": "0 0% 12%",
  "--popover-foreground": "0 0% 96%",
  "--primary": "0 0% 96%",
  "--primary-foreground": "0 0% 8%",
  "--secondary": "0 0% 18%",
  "--secondary-foreground": "0 0% 96%",
  "--muted": "0 0% 18%",
  "--muted-foreground": "0 0% 67%",
  "--accent": "0 0% 18%",
  "--accent-foreground": "0 0% 96%",
  "--destructive": "0 62.8% 50%",
  "--destructive-foreground": "0 0% 98%",
  "--border": "0 0% 20%",
  "--input": "0 0% 20%",
  "--ring": "0 0% 84%",
  "--brand": "152 60% 45%",
  "--brand-foreground": "0 0% 8%",
};

const tokens = plugin(({ addBase, addUtilities }) => {
  addBase({
    ":root": light,
    "@media (prefers-color-scheme: dark)": { ":root": dark },
    "*": { borderColor: "hsl(var(--border))" },
    html: { WebkitTapHighlightColor: "transparent" },
    body: {
      backgroundColor: "hsl(var(--background))",
      color: "hsl(var(--foreground))",
      WebkitFontSmoothing: "antialiased",
      MozOsxFontSmoothing: "grayscale",
      overscrollBehaviorY: "none",
    },
  });
  addUtilities({
    ".pb-safe": { paddingBottom: "env(safe-area-inset-bottom)" },
    ".pt-safe": { paddingTop: "env(safe-area-inset-top)" },
    ".no-scrollbar": { scrollbarWidth: "none" },
    ".no-scrollbar::-webkit-scrollbar": { display: "none" },
  });
});

const preset: Partial<Config> = {
  darkMode: ["class"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-space-grotesk)", "system-ui", "sans-serif"],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        secondary: { DEFAULT: "hsl(var(--secondary))", foreground: "hsl(var(--secondary-foreground))" },
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        accent: { DEFAULT: "hsl(var(--accent))", foreground: "hsl(var(--accent-foreground))" },
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        popover: { DEFAULT: "hsl(var(--popover))", foreground: "hsl(var(--popover-foreground))" },
        brand: { DEFAULT: "hsl(var(--brand))", foreground: "hsl(var(--brand-foreground))" },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      // Used by state-icon.tsx. Every loop rests for most of its length.
      keyframes: {
        draw: {
          from: { strokeDasharray: "1 1", strokeDashoffset: "1" },
          to: { strokeDasharray: "1 1", strokeDashoffset: "0" },
        },
        swing: {
          "0%, 30%, 100%": { transform: "rotate(0)" },
          "5%, 15%": { transform: "rotate(12deg)" },
          "10%, 20%": { transform: "rotate(-12deg)" },
        },
        turn: { "0%, 70%": { transform: "rotate(0)" }, "90%, 100%": { transform: "rotate(180deg)" } },
        look: {
          "0%, 40%, 100%": { transform: "translate(0, 0)" },
          "10%, 20%": { transform: "translate(-12%, 6%)" },
          "30%": { transform: "translate(8%, -4%)" },
        },
      },
      animation: {
        draw: "draw 0.9s ease-out",
        swing: "swing 4s 1s ease-in-out infinite",
        turn: "turn 4s 1s ease-in-out infinite",
        look: "look 5s 1s ease-in-out infinite",
      },
    },
  },
  plugins: [animate, tokens],
};

export default preset;
