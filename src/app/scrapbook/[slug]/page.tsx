import type { Metadata } from "next";
import { findBoard } from "@/server/boards";
import { BoardPage } from "../board-page";

export const metadata: Metadata = { title: { absolute: "isha's scrapbook" } };
export const dynamic = "force-dynamic";

export default async function NamedBoard({ params }: { params: Promise<{ slug: string }> }) {
  return <BoardPage board={findBoard((await params).slug)} />;
}
