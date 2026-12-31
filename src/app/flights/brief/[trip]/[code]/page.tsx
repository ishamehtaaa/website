import type { Metadata } from "next";
import { BriefPage } from "@/features/flights/components/brief-page";

export const metadata: Metadata = { title: { absolute: "flights · plans" }, robots: { index: false, follow: false } };

export default BriefPage;
