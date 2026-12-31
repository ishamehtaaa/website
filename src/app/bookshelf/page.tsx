import type { Metadata } from "next";
import { loginPath } from "@/lib/site";
import { redirect } from "next/navigation";
import type { BookDraft } from "@/lib/types";
import { isHttpUrl } from "@/lib/url";
import { isOwner } from "@/server/auth";
import { listBooks } from "@/features/bookshelf/server/bookshelf";
import { Bookshelf } from "@/features/bookshelf/components/bookshelf";
import "@/features/bookshelf/bookshelf.css";

export const metadata: Metadata = {
  title: { absolute: "isha's bookshelf" },
  manifest: "/bookshelf.webmanifest",
  icons: { apple: "/icons/bookshelf-180.png" },
  appleWebApp: { capable: true, title: "notes" },
};

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

// A prefilled add: /bookshelf?add&url=…&title=…, which the Android share sheet
// (the manifest's share_target) and an iOS Shortcut both open. Shared text often
// carries the link inside it, so dig one out.
function sharedDraft(q: Search): BookDraft | null {
  if (!("add" in q) && !("url" in q) && !("text" in q)) return null;
  const url = one(q.url) || one(q.text).match(/https?:\/\/\S+/)?.[0] || "";
  const title = one(q.title);
  return {
    url,
    title: isHttpUrl(title) ? "" : title,
    author: one(q.author),
    status: one(q.status) === "queue" ? "queue" : "read",
  };
}

export default async function BookshelfPage({ searchParams }: { searchParams: Promise<Search> }) {
  const draft = sharedDraft(await searchParams);
  const owner = await isOwner();

  // sharing to the app while logged out: log in, then land back on the same add
  if (draft && !owner) {
    const back = new URLSearchParams({ add: "", ...(draft as Record<string, string>) });
    redirect(loginPath(`/bookshelf?${back}`));
  }

  return (
    <div className="bookshelf-page shell">
      <Bookshelf initial={listBooks()} owner={owner} shared={draft} />
    </div>
  );
}
