import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: "#FFFFFF",
        canvas: "#F5F7FA",
        ink: "#0F172A",
        muted: "#64748B",
        line: "#E2E8F0",
        accent: "#2563EB",
        accentsoft: "#EFF6FF",
        ok: "#16A34A",
        warn: "#D97706",
        danger: "#DC2626",
      },
      boxShadow: {
        card: "0 1px 3px 0 rgba(15, 23, 42, 0.07), 0 1px 2px -1px rgba(15, 23, 42, 0.07)",
        pop: "0 8px 30px rgba(15, 23, 42, 0.12)",
      },
      borderRadius: { xl: "0.9rem", "2xl": "1.1rem" },
    },
  },
  plugins: [],
};
export default config;
