import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cited — answers from your documents, with receipts",
  description: "Upload contracts, policies and reports. Ask in plain language. Every answer shows the exact passage it came from.",
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = { themeColor: "#f4f6f9" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
