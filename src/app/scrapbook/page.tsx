import type { Metadata } from "next";
import { mainBoard } from "@/server/boards";
import { BoardPage } from "./board-page";

export const metadata: Metadata = { title: { absolute: "isha's scrapbook" } };

export default function MainBoard() {
  return <BoardPage board={mainBoard()} />;
}
