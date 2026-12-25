"use client";
import { lazy, Suspense } from "react";

// The sea with one small boat on it, for the not-found page. Next sends that
// page along with every other, so this only fetches the sea when it's shown.
const Shore = lazy(() => import("./Shore").then(m => ({ default: m.Shore })));

export const LostBoat = () => (
  <Suspense>
    <Shore boats={["short"]} />
  </Suspense>
);
