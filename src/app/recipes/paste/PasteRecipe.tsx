"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { maxRecipePaste, parseRecipePaste } from "@/lib/paste-recipe";
import type { RecipeDraft } from "@/lib/recipe-draft";
import { RecipeEditor } from "../RecipeEditor";

export function PasteRecipe({ ingredientNames }: { ingredientNames: string[] }) {
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<RecipeDraft | null>(null);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (draft) heading.current?.focus();
  }, [draft]);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      setDraft(parseRecipePaste(text));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t read the recipe.");
    }
  }

  if (draft) return (
    <>
      <h2 className="recipe-paste-title" tabIndex={-1} ref={heading}>Review recipe</h2>
      <RecipeEditor draft={draft} ingredientNames={ingredientNames} />
    </>
  );

  return (
    <form className="recipe-edit-form recipe-paste-form" onSubmit={review}>
      <label>Recipe text
        <textarea value={text} onChange={event => setText(event.target.value)} required rows={12}
          maxLength={maxRecipePaste} aria-describedby="recipe-paste-help" />
      </label>
      <p id="recipe-paste-help">Include the title, ingredients, directions, and original link if you have it.</p>
      {error && <p role="alert" className="recipe-error">{error}</p>}
      <div className="recipe-edit-actions">
        <button className="btn primary" type="submit">Review recipe</button>
        <Link className="btn" href="/recipes">Cancel</Link>
      </div>
    </form>
  );
}
