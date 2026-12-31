"use client";
import { useEffect, useState } from "react";
import type { Haul } from "@/features/flights/server/flights";
import { HaulIcon } from "./haul-icon";
import { Sun, type SunAt } from "./sun";

// The sea along the bottom of the page: boats going by under a sun that keeps
// the visitor's own hours. Just for looking at, so screen readers skip it.
export function Shore({ boats }: { boats: Haul[] }) {
  const [sky, setSky] = useState<SunAt | null>(null);
  useEffect(() => {
    const update = () => setSky(skyAt(new Date().getHours()));
    update();
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return (
    <div className="shore" data-sky={sky} aria-hidden="true">
      {sky && (
        <span className={`sky ${sky}`}>
          <Sun at={sky} />
        </span>
      )}
      {sky === "night" && <i className="shooting-star" />}
      <i className="sea far" />
      {boats.map(b => (
        <span key={b} className={`boat ${b}`}>
          <HaulIcon haul={b} />
        </span>
      ))}
      <i className="sea" />
      {/* a message in it: thrown in when someone signs the guestbook (front-page.css) */}
      <svg className="bottle" viewBox="0 0 26 12">
        <path d="M1.5 3.5Q1.5 1.5 3.5 1.5H14.5L19 4H22V8H19L14.5 10.5H3.5Q1.5 10.5 1.5 8.5Z" fill="#bfe3d0" fillOpacity=".75" stroke="#5f9d86" strokeWidth=".9" />
        <path d="M22 4.2H24.6V7.8H22Z" fill="#b9794a" />
        <path d="M5 4H12V8H5Z" fill="#fff8e6" stroke="#cbb98f" strokeWidth=".5" />
      </svg>
      <i className="sea near" />
      <i className="shower" />
    </div>
  );
}

function skyAt(hour: number): SunAt {
  if (hour < 5 || hour >= 21) return "night";
  if (hour < 9) return "rise";
  return hour < 17 ? "noon" : "set";
}
