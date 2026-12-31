import type { Metadata } from "next";
import { mainBoard } from "@/features/scrapbook/server/boards";
import { BoardPage } from "@/features/scrapbook/components/board-page";

export const metadata: Metadata = { title: { absolute: "isha's scrapbook" } };

export default function MainBoard() {
  return <BoardPage board={mainBoard()} />;
}
