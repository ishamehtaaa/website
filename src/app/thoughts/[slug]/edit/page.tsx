import type { Metadata } from "next";
import { EditPostPage } from "@/features/posts/components/pages";

export const metadata: Metadata = { title: "edit thought", robots: { index: false, follow: false } };
export default EditPostPage("thought");
