import type { Metadata } from "next";
import { FlightsPage } from "@/features/flights/components/flights-page";

export const metadata: Metadata = { title: { absolute: "flights" }, robots: { index: false, follow: false } };

export default FlightsPage;
