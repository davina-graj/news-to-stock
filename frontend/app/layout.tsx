import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Fonts are self-hosted from npm packages rather than fetched from Google Fonts
// at build time. That fetch made builds depend on what Google's CSS API returned
// to the build machine, and broke the Vercel build when it returned font URLs
// next/font could not parse. Both are variable fonts, so one file covers every
// weight used.
const display = localFont({
  src: "../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2",
  variable: "--font-display",
  weight: "500 700",
  display: "swap",
  fallback: ["Georgia", "serif"],
});

const sans = localFont({
  src: "../node_modules/@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2",
  variable: "--font-sans",
  weight: "400 700",
  display: "swap",
  fallback: ["Segoe UI", "sans-serif"],
});

export const metadata: Metadata = {
  title: "NewsToStock — Article → Theme → Market Impact",
  description:
    "Paste a news article to extract market themes and compare related S&P 500 and ETF performance.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${display.variable} ${sans.variable} min-h-screen font-sans antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
