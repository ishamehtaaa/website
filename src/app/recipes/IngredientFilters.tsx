"use client";

import { useRef, useState } from "react";
import { maxIngredientFilters, maxIngredientLength, recipeIngredientTerms } from "@/lib/recipe-filters";

export function IngredientFilters({ initial, names }: { initial: string[]; names: string[] }) {
  const [selected, setSelected] = useState(initial);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const full = selected.length >= maxIngredientFilters;

  function addIngredient() {
    if (!draft.trim() || full) return;
    setSelected(recipeIngredientTerms([...selected, draft]));
    setDraft("");
    input.current?.focus();
  }

  return (
    <div className="recipe-ingredient-filters">
      <label htmlFor="recipe-ingredient-filter">Ingredients</label>
      {selected.length > 0 && (
        <ul className="recipe-ingredient-chips" aria-label="Selected ingredients">
          {selected.map(term => (
            <li key={term}>
              <input type="hidden" name="ingredient" value={term} />
              <button type="button" className="btn" aria-label={`Remove ${term} filter`}
                onClick={() => setSelected(previous => previous.filter(value => value !== term))}>
                {term} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="recipe-ingredient-entry">
        <input id="recipe-ingredient-filter" ref={input} type="search" name="ingredient" list="recipe-ingredients"
          value={draft} onChange={event => setDraft(event.target.value)} maxLength={maxIngredientLength}
          placeholder={full ? `Up to ${maxIngredientFilters} ingredients` : "e.g. olive oil"} disabled={full} />
        <button type="button" className="btn" aria-label="Add ingredient" disabled={!draft.trim() || full}
          onClick={addIngredient}>Add</button>
      </div>
      <datalist id="recipe-ingredients">
        {names.map(name => <option key={name} value={name} />)}
      </datalist>
    </div>
  );
}
