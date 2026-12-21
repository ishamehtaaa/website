import type { Metadata } from "next";
import { NewPostPage } from "../../thoughts/views";

export const metadata: Metadata = { title: "new project", robots: { index: false, follow: false } };
export default NewPostPage("project");
