import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { Critters } from "@/components/critters";
import { Flash } from "@/components/flash";
import { FriendLinkProvider } from "@/components/friend-link";
import { SideNav } from "@/components/side-nav";
import { THEME_COLOR, THEME_SCRIPT } from "@/lib/theme";
import { friendLink, isOwner } from "@/server/auth";
import "./globals.css";

// Geist everywhere, the same type as the flights pages (airplane's dashboard).
const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: { default: "isha's house", template: "%s · isha's house" },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  // a scrapbook board wider than the phone scrolls, and doesn't zoom out and
  // take the top bar with it
  minimumScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // the theme script sets data-theme on <html> before React hydrates
    <html lang="en" className={geist.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <FriendLinkProvider link={(await isOwner()) ? friendLink() : null}>{children}</FriendLinkProvider>
        <SideNav />
        <Flash />
        <Critters />
      </body>
    </html>
  );
}
