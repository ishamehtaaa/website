import type { Metadata } from "next";
import { boardById } from "@/server/boards";
import { BoardPage } from "./board-page";

export const metadata: Metadata = { title: { absolute: "isha's scrapbook" } };
export const dynamic = "force-dynamic";

export default function MainBoard() {
  return <BoardPage board={boardById(null)} />;
}
