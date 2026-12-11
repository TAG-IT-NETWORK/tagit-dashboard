import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ThemeScript } from "@tagit/ui/theme-script";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "TAG IT Business",
  description: "Prove your products are real. Manage your verified products in one place.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The theme class is set by ThemeScript before paint (ADMIN-UX-2), so the
    // server and the first client render differ on <html> by design.
    <html lang="en" className="motion-safe:scroll-smooth" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className={inter.className}>{children}</body>
    </html>
  );
}
