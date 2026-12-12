import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "QuantDeck Terminal — Quantitative Backtesting & Strategy Research",
  description:
    "Institutional-grade quantitative trading backtester with zero look-ahead vectorized execution, TradingView Lightweight Charts, equity/drawdown analytics, and trade blotter.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`dark ${inter.variable} ${jetbrainsMono.variable} h-full`}
    >
      <body className="min-h-full bg-[#0B0E14] text-[#E6EDF7] antialiased">
        {children}
      </body>
    </html>
  );
}
