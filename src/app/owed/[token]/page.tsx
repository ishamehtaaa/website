import type { Metadata } from "next";
import { OwedPage } from "@/features/money/components/owed-page";

export const metadata: Metadata = {
  title: { absolute: "what you owe isha" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default OwedPage;
