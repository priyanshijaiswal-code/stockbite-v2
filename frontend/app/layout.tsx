import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "StockBite V2 — Pantry & Kitchen Manager",
  description: "Organize pantry, fridge & freezer inventory, track expiry dates, reduce waste, and auto-generate shopping lists.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body suppressHydrationWarning className="bg-[#FAF7F2] text-[#3E372F] font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
