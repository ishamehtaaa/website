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
    <>
      <div>
        {selected.map(term => <input key={term} type="hidden" name="ingredient" value={term} />)}
        <label className="label" htmlFor="recipe-ingredient-filter">ingredients</label>
        <div className="recipe-ingredient-entry">
          <input id="recipe-ingredient-filter" ref={input} type="search" name="ingredient" list="recipe-ingredients"
            value={draft} onChange={event => setDraft(event.target.value)} maxLength={maxIngredientLength}
            placeholder={full ? `up to ${maxIngredientFilters} ingredients` : "e.g. olive oil"} disabled={full} />
          <button type="button" className="btn" aria-label="add ingredient" disabled={!draft.trim() || full}
            onClick={addIngredient}>add</button>
        </div>
      </div>
      {selected.length > 0 && (
        <ul className="chips" aria-label="selected ingredients">
          {selected.map(term => (
            <li key={term}>
              <button type="button" className="chip" aria-label={`remove ${term} filter`}
                onClick={() => setSelected(previous => previous.filter(value => value !== term))}>
                {term} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <datalist id="recipe-ingredients">
        {names.map(name => <option key={name} value={name} />)}
      </datalist>
    </>
  );
}
