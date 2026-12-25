import type { Metadata } from "next";
import { NewPostPage } from "@/components/posts/pages";

export const metadata: Metadata = { title: "new thought", robots: { index: false, follow: false } };
export default NewPostPage("thought");
