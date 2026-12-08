"use client";
import { usePathname } from "next/navigation";

// "log in", coming back to this page afterwards
export function LoginLink() {
  const here = usePathname() || "/";
  return <a href={`/login?next=${encodeURIComponent(here)}`}>log in</a>;
}
