import type { Metadata, Viewport } from "next";
import { Flash } from "@/components/Flash";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "isha's house", template: "%s · isha's house" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0f0f0f" },
    { media: "(prefers-color-scheme: light)", color: "#fbfbf9" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Flash />
      </body>
    </html>
  );
}
