import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Bloomberg-ish dark palette: black bg, amber accents, terminal greens/reds
        terminal: {
          bg: "#000000",
          panel: "#0a0a0a",
          panelAlt: "#111111",
          border: "#222222",
          text: "#e6e6e6",
          dim: "#888888",
          amber: "#ffb000",
          amberDim: "#cc8c00",
          green: "#00ff88",
          red: "#ff3b3b",
          blue: "#33b1ff",
        },
      },
      fontFamily: {
        mono: ["'JetBrains Mono'", "'Menlo'", "'Monaco'", "monospace"],
      },
      keyframes: {
        // Travels exactly one copy of a two-copy row, so the loop is seamless.
        // Duration is set per-instance: it scales with how much is on the tape.
        marquee: {
          from: { transform: "translateX(0)" },
          to: { transform: "translateX(-50%)" },
        },
      },
      animation: {
        marquee: "marquee linear infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
