"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { maxRecipePaste, parseRecipePaste } from "@/features/recipes/lib/paste-recipe";
import type { RecipeDraft } from "@/features/recipes/lib/recipe-draft";
import { RecipeEditor } from "./recipe-editor";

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
      setError(err instanceof Error ? err.message : "couldn’t read the recipe.");
    }
  }

  if (draft) return (
    <>
      <h2 className="shead" tabIndex={-1} ref={heading}>review recipe</h2>
      <RecipeEditor draft={draft} ingredientNames={ingredientNames} />
    </>
  );

  return (
    <form className="form recipe-fields" onSubmit={review}>
      <label>
        <span className="label">recipe text</span>
        <textarea value={text} onChange={event => setText(event.target.value)} required rows={12}
          maxLength={maxRecipePaste} aria-describedby="recipe-paste-help" />
      </label>
      <p id="recipe-paste-help" className="hint">title, ingredients, directions, and the link if you have it</p>
      {error && <p role="alert" className="err">{error}</p>}
      <div className="form-actions">
        <button className="btn primary" type="submit">review recipe</button>
        <Link className="btn" href="/recipes">cancel</Link>
      </div>
    </form>
  );
}
