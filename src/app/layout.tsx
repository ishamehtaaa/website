import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { Flash } from "@/components/Flash";
import { SideNav } from "@/components/SideNav";
import "./globals.css";

// Geist everywhere, the same type as the flights pages (airplane's dashboard).
const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });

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
    <html lang="en" className={geist.variable}>
      <body>
        {children}
        <SideNav />
        <Flash />
      </body>
    </html>
  );
}
