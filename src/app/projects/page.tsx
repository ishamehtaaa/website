import type { Metadata } from "next";
import { PostList } from "@/features/posts/components/pages";

export const metadata: Metadata = { title: "projects" };

export default function Page() {
  return <PostList kind="project" />;
}
