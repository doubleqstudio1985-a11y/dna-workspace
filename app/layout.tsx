import type { Metadata, Viewport } from "next";
import { Inter, Lexend } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

const inter = Inter({ subsets: ["latin", "vietnamese"], variable: "--font-inter" });
// Bản cũ dùng Outfit, nhưng Outfit không có dấu tiếng Việt; Lexend cùng dáng và đủ dấu.
const lexend = Lexend({ subsets: ["latin", "vietnamese"], variable: "--font-lexend" });

export const metadata: Metadata = { title: { default: "DNA workspace", template: "%s · DNA workspace" }, robots: { index: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const mode = (await cookies()).get("mode")?.value === "light" ? "light" : "dark";
  return (
    <html lang="vi" data-mode={mode} className={`${inter.variable} ${lexend.variable}`}>
      <body>{children}</body>
    </html>
  );
}
