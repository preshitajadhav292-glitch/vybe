import type { Metadata, Viewport } from "next";
import "@fontsource-variable/anybody/standard.css";
import "@fontsource-variable/hanken-grotesk";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: { default: "VYBEE · Music hits differently when it's shared", template: "%s · VYBEE" },
  description: "Discover music, listen together in live rooms, and find the people who share your taste.",
};
export const viewport: Viewport = { themeColor: "#08070c", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
