import type { Config } from "tailwindcss";

const neutrals = ["stone", "gray", "zinc", "neutral", "slate"] as const;
const surfaces = Object.fromEntries(neutrals.map((family) => [family, Object.fromEntries([50, 100, 200, 300].map((shade) => [shade, `rgb(var(--surface-${family}-${shade}) / <alpha-value>)`]))]));
const neutralText = Object.fromEntries(neutrals.map((family) => [family, Object.fromEntries([400, 500, 600, 700, 800, 900, 950].map((shade) => [shade, `rgb(var(--text-${family}-${shade}) / <alpha-value>)`]))]));
const neutralBorders = Object.fromEntries(neutrals.map((family) => [family, Object.fromEntries([50, 100, 200, 300, 400].map((shade) => [shade, `rgb(var(--border-${family}-${shade}) / <alpha-value>)`]))]));
// CSS variables preserve each existing light shade and adapt legacy product
// surfaces; intentionally dark code and media stages retain their colors.

export default {
  darkMode: ["class"],
  content: {
    relative: true,
    files: [
      "../commons-courses/components/code-lab/*.{ts,tsx}",
      "../commons-courses/components/ui/popover.tsx",
      "../commons-courses/components/copilot/copilot-chrome.tsx",
      "./pages/**/*.{js,ts,jsx,tsx,mdx}",
      "./components/**/*.{js,ts,jsx,tsx,mdx}",
      "./app/**/*.{js,ts,jsx,tsx,mdx}",
      "../commons-desktop/renderer/**/*.{js,ts,jsx,tsx}",
    ],
  },
  theme: {
    extend: {
      fontFamily: {
        // Space Grotesk is the shared brand face across headings, labels and body copy.
        space: [
          "var(--font-space-grotesk)",
          "Helvetica",
          "Arial",
          "sans-serif",
        ],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        // Soft elevation scale: `composer` is the strongest (chat input),
        // `card` is the moderate default for cards/panels/icon buttons.
        composer:
          "0 12px 32px -12px rgba(28, 25, 23, 0.14), 0 4px 12px -4px rgba(28, 25, 23, 0.08), 0 1px 3px rgba(28, 25, 23, 0.05)",
        card: "0 2px 8px -2px rgba(28, 25, 23, 0.06), 0 1px 2px rgba(28, 25, 23, 0.04)",
        floating:
          "0 8px 24px -8px rgba(28, 25, 23, 0.12), 0 2px 6px -2px rgba(28, 25, 23, 0.05)",
      },
      backgroundColor: { white: "rgb(var(--surface-white) / <alpha-value>)", ...surfaces },
      textColor: neutralText,
      borderColor: neutralBorders,
      colors: {
        // Page canvas sits between stone-50 and the white used on cards.
        page: "hsl(var(--page))",
        sidebar: "hsl(var(--sidebar))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        brand: {
          yellow: "var(--brand-yellow)",
          pink: "var(--brand-pink)",
          mint: "var(--brand-mint)",
          cyan: "var(--brand-cyan)",
          blue: "var(--brand-blue)",
          lilac: "var(--brand-lilac)",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "caret-blink": {
          "0%, 45%": {
            opacity: "1",
          },
          "50%, 95%": {
            opacity: "0",
          },
          "100%": {
            opacity: "1",
          },
        },
        float: {
          "0%, 100%": {
            transform: "translateY(0)",
          },
          "50%": {
            transform: "translateY(-10px)",
          },
        },
        "background-position-spin": {
          "0%": {
            backgroundPosition: "top center",
          },
          "100%": {
            backgroundPosition: "bottom center",
          },
        },
        grid: {
          "0%": {
            transform: "translateY(-50%)",
          },
          "100%": {
            transform: "translateY(0)",
          },
        },
        "accordion-down": {
          from: {
            height: "0",
          },
          to: {
            height: "var(--radix-accordion-content-height)",
          },
        },
        "accordion-up": {
          from: {
            height: "var(--radix-accordion-content-height)",
          },
          to: {
            height: "0",
          },
        },
      },
      animation: {
        "caret-blink": "caret-blink 1.1s steps(1) infinite",
        float: "float 3s ease-in-out infinite",
        "background-position-spin":
          "background-position-spin 3000ms infinite alternate",
        grid: "grid 15s linear infinite",
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
