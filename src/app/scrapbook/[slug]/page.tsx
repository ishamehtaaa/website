import type { Metadata } from "next";
import { findBoard } from "@/features/scrapbook/server/boards";
import { BoardPage } from "@/features/scrapbook/components/board-page";

export const metadata: Metadata = { title: { absolute: "isha's scrapbook" } };

export default async function NamedBoard({ params }: { params: Promise<{ slug: string }> }) {
  return <BoardPage board={findBoard((await params).slug)} />;
}
