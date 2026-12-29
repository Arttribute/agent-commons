import type { Config } from "tailwindcss";

const neutrals = ["stone", "gray", "zinc", "neutral", "slate"] as const;
const surfaces = Object.fromEntries(neutrals.map((family) => [family, Object.fromEntries([50, 100, 200, 300].map((shade) => [shade, `rgb(var(--night-surface-${shade}, var(--surface-${family}-${shade})) / <alpha-value>)`]))]));
const neutralText = Object.fromEntries(neutrals.map((family) => [family, Object.fromEntries([400, 500, 600, 700, 800, 900, 950].map((shade) => [shade, `rgb(var(--night-text-${shade}, var(--text-${family}-${shade})) / <alpha-value>)`]))]));
const neutralBorders = Object.fromEntries(neutrals.map((family) => [family, Object.fromEntries([50, 100, 200, 300, 400].map((shade) => [shade, `rgb(var(--night-border-${shade}, var(--border-${family}-${shade})) / <alpha-value>)`]))]));
// CSS variables preserve each existing light shade and adapt legacy product
// surfaces; intentionally dark code and media stages retain their colors.

export default {
  darkMode: ["class"],
  content: {
    relative: true,
    files: [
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
        control: "inset 0 1px 1px var(--rim), inset 0 -2px 3px var(--shade), 0 1px 2px var(--shade)",
        solid: "inset 0 1px 1px rgb(255 255 255 / .28), inset 0 -2px 3px rgb(0 0 0 / .14), 0 2px 4px var(--depth)",
        selected: "inset 0 0 0 1px hsl(var(--border) / .85), inset 0 2px 1px var(--rim), inset 0 -3px 5px var(--shade), 0 1px 3px var(--shade)",
        field: "inset 0 2px 4px var(--recess), 0 1px 0 var(--rim)",
        composer: "inset 0 1px 2px var(--rim), inset 0 -2px 5px var(--shade), 0 10px 26px -12px var(--depth), 0 2px 5px var(--shade)",
        card: "inset 0 1px 1px var(--rim), inset 0 -2px 4px var(--shade), 0 3px 9px -3px var(--depth), 0 1px 2px var(--shade)",
        floating: "inset 0 1px 1px var(--rim), inset 0 -3px 6px var(--shade), 0 14px 32px -10px var(--depth), 0 2px 8px var(--shade)",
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
