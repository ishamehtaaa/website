import type { Metadata } from "next";
import { EditPostPage } from "@/components/posts/pages";

export const metadata: Metadata = { title: "edit thought", robots: { index: false, follow: false } };
export default EditPostPage("thought");
