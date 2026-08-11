/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "#0f1c24",
        fog: "#e8eef1",
        slate: "#5a6f7a",
        tide: "#1a6b6b",
        tideDark: "#0f4f4f",
        copper: "#c47a3a",
        chart: {
          1: "#1a6b6b",
          2: "#c47a3a",
          3: "#2d5a87",
          4: "#8b4d6b",
          5: "#5a7a3a",
          6: "#6b5a8b",
          7: "#a65d3a",
          8: "#3a7a8b",
        },
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "Segoe UI", "sans-serif"],
      },
      backgroundImage: {
        atmosphere:
          "radial-gradient(ellipse 90% 60% at 10% -10%, rgba(26,107,107,0.18), transparent 55%), radial-gradient(ellipse 70% 50% at 100% 0%, rgba(196,122,58,0.12), transparent 50%), linear-gradient(165deg, #f4f7f8 0%, #e8eef1 45%, #dfe8eb 100%)",
      },
    },
  },
  plugins: [],
};
