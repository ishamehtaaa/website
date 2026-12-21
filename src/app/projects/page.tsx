import type { Metadata } from "next";
import { PostList } from "../thoughts/views";

export const metadata: Metadata = { title: "projects" };

export default function Page() {
  return <PostList kind="project" />;
}
