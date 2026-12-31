"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const PAUSE_MS = 200;

// One box for names and ingredients. The list under it follows as I type.
export function RecipeSearch({ query, work, archived }: { query: string; work?: string; archived: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(query);
  const asked = useRef(query);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // changed from elsewhere: clear filters, or back
  useEffect(() => {
    if (query === asked.current) return;
    asked.current = query;
    setText(query);
  }, [query]);
  useEffect(() => () => clearTimeout(timer.current), [work, archived]);

  function find(value: string) {
    clearTimeout(timer.current);
    asked.current = value.trim();
    const params = new URLSearchParams();
    if (asked.current) params.set("q", asked.current);
    if (work) params.set("work", work);
    if (archived) params.set("view", "archived");
    router.replace(params.size ? `/recipes?${params}` : "/recipes", { scroll: false });
  }

  return (
    <form action="/recipes" role="search" className="form recipe-search" onSubmit={event => {
      event.preventDefault();
      find(text);
    }}>
      <input type="search" name="q" className="input" value={text} maxLength={100} autoComplete="off" enterKeyHint="search"
        aria-label="search by name or ingredients" placeholder="name or ingredients, e.g. lemon garlic"
        onChange={event => {
          const { value } = event.target;
          setText(value);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => find(value), PAUSE_MS);
        }} />
    </form>
  );
}
