// Intercept and hide the annoying Tailwind CDN warning
const originalWarn = console.warn;
console.warn = function (...args) {
  if (
    args[0] &&
    typeof args[0] === "string" &&
    args[0].includes("cdn.tailwindcss.com")
  )
    return;
  originalWarn.apply(console, args);
};

// Tailwind Configuration
window.tailwind = {
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        display: ["Space Grotesk", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
      colors: {
        surface: {
          0: "var(--bg-0)",
          1: "var(--bg-1)",
          2: "var(--bg-2)",
          3: "var(--bg-3)",
        },
        edge: "var(--border)",
        txt: { 0: "var(--text-0)", 1: "var(--text-1)", 2: "var(--text-2)" },
        accent: {
          DEFAULT: "var(--accent)",
          hover: "var(--accent-hover)",
          muted: "var(--accent-muted)",
        },
      },
    },
  },
};
