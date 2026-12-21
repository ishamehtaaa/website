import type { Metadata } from "next";
import { NewPostPage } from "../views";

export const metadata: Metadata = { title: "new thought", robots: { index: false, follow: false } };
export default NewPostPage("thought");
