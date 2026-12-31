"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { firstVisit, store } from "@/lib/storage";

const COUNTED = "counted";

// Shows the count the page was rendered with, and adds this browser to it the
// first time it visits.
export function VisitCount({ initial }: { initial: number }) {
  const [count, setCount] = useState(initial);

  useEffect(() => {
    if (!firstVisit(COUNTED)) return;
    api<{ visits: number }>("/api/visits", { method: "POST" })
      .then(d => setCount(d.visits))
      .catch(() => store(COUNTED, null));
  }, []);

  return (
    <p className="count">
      {count.toLocaleString("en-US")} {count === 1 ? "visitor" : "visitors"}
    </p>
  );
}
