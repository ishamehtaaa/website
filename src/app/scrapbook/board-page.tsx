import { notFound } from "next/navigation";
import type { Board } from "@/db/schema";
import { viewer } from "@/server/auth";
import { accessTo, listBoards, summary } from "@/server/boards";
import { listItems } from "@/server/scrapbook";
import { Scrapbook } from "./Scrapbook";
import "./scrapbook.css";

// One board's page, shared by /scrapbook (the main board) and /scrapbook/[slug].
// A board you can't see is a plain 404, the same as one that doesn't exist.
export async function BoardPage({ board }: { board: Board | undefined }) {
  if (!board) notFound();
  const access = await accessTo(board);
  if (!access.view) notFound();

  return (
    <div className="scrapbook-page">
      <Scrapbook
        key={board.id}
        board={summary(board)}
        initialItems={listItems(board.id)}
        boards={(await viewer()) ? (await listBoards()).map(summary) : []}
        access={access}
        shareUrl={access.owner && board.shareToken ? `/share/${board.shareToken}` : null}
      />
    </div>
  );
}
