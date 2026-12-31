"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

const COUNTED = "counted";

// Shows the count the page was rendered with, and adds this browser to it the
// first time it visits.
export function VisitCount({ initial }: { initial: number }) {
  const [count, setCount] = useState(initial);

  useEffect(() => {
    try {
      if (localStorage.getItem(COUNTED)) return;
      localStorage.setItem(COUNTED, "1");
    } catch {
      // Without a marker every reload would count as a new visitor.
      return;
    }
    api<{ visits: number }>("/api/visits", { method: "POST" })
      .then(d => setCount(d.visits))
      .catch(() => localStorage.removeItem(COUNTED));
  }, []);

  return (
    <p className="count">
      {count.toLocaleString("en-US")} {count === 1 ? "visitor" : "visitors"}
    </p>
  );
}
