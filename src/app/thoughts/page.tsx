import type { Metadata } from "next";
import { PostList } from "@/features/posts/components/pages";

export const metadata: Metadata = { title: "thoughts" };

export default function Page() {
  return <PostList kind="thought" />;
}
