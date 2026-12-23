import type { Config } from "tailwindcss";

export default {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "../../packages/ui/src/components/auth-shell.tsx",
  ],
  darkMode: "class",
  theme: {
    extend: {
      // Neutral greys; 800 to 950 are the charcoals dark mode is built from.
      colors: {
        gray: {
          50: "#f8f8f8",
          100: "#f3f3f3",
          200: "#e8e8e8",
          300: "#d1d1d1",
          400: "#ababab",
          500: "#737373",
          600: "#545454",
          700: "#3d3d3d",
          800: "#2e2e2e",
          900: "#1f1f1f",
          950: "#141414",
        },
      },
      fontFamily: {
       sans: ["var(--font-space-grotesk)", "system-ui", "sans-serif"],
      },
      borderRadius: {
        DEFAULT: "0.375rem", // 6px - default rounded
        none: "0",
        sm: "0.125rem",
        md: "0.375rem",
        lg: "0.5rem",
        xl: "0.75rem",
        "2xl": "1rem",
        "3xl": "1.5rem",
        full: "9999px",
      },
      animation: {
        "fade-in": "fadeIn 0.3s ease-in-out",
        "slide-up": "slideUp 0.4s ease-out",
      },
      keyframes: {
        fadeIn: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        slideUp: {
          "0%": { transform: "translateY(20px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
      },
    },
  },
  plugins: [],
} satisfies Config;


