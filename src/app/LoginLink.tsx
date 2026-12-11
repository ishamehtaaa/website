"use client";
import { usePathname } from "next/navigation";

// "log in", coming back to this page afterwards
export function LoginLink() {
  const here = usePathname() || "/";
  return <a className="btn" href={`/login?next=${encodeURIComponent(here)}`}>log in</a>;
}
