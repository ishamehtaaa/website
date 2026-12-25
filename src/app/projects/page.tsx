import type { Metadata } from "next";
import { PostList } from "@/components/posts/pages";

export const metadata: Metadata = { title: "projects" };

export default function Page() {
  return <PostList kind="project" />;
}
