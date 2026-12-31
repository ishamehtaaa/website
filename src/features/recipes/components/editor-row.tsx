"use client";

import type { KeyboardEvent, PointerEvent } from "react";
import type { RecipeDraftRow } from "@/features/recipes/lib/recipe-draft";
import { cx } from "@/lib/text";
import { formatIngredient, parseAmount, recipeUnits } from "@/features/recipes/lib/recipe-measurements.mjs";

export type Row = { id: number } & RecipeDraftRow;
type Ingredient = Extract<Row, { kind: "ingredient" }>;

const unitLabels: Record<string, string> = { g: "g · grams", kg: "kg · kilograms", ml: "mL · milliliters", l: "L · liters", tsp: "tsp · teaspoons", tbsp: "tbsp · tablespoons", oz: "oz · ounces", lb: "lb · pounds" };

// how the recipe page will show it
function ingredientText(row: Ingredient) {
  const amount = parseAmount(row.quantity) ?? { amount: null, amountMax: null };
  return formatIngredient({ ...amount, unit: row.unit || null, description: row.description || row.name });
}

// why a row can't be saved, if it can't
export function rowProblem(row: Row) {
  if (row.kind !== "ingredient") return null;
  if (!row.description.trim() && !row.name.trim()) return "say what this ingredient is, or remove it";
  const amount = parseAmount(row.quantity);
  if (!amount) return "that amount doesn't work. try 2, 1½, 0.5 or 2–3";
  if (row.unit && amount.amount === null) return "a unit needs an amount";
  return null;
}

// One line of the recipe: a grip to move it, what it says, and × to remove.
// An ingredient is a line of text until it's tapped, which opens its parts.
export function EditorRow({ row, open, problem, style, className, onGrip, onStep, onChange, onToggle, onRemove }: {
  row: Row;
  open: boolean;
  problem?: string | null;
  style?: React.CSSProperties;
  className?: string;
  onGrip: (event: PointerEvent) => void;
  onStep: (offset: -1 | 1) => void;
  onChange: (row: Row) => void;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const text = row.kind === "ingredient" ? ingredientText(row) || "new ingredient" : row.text;
  const what = text.length > 40 ? `${text.slice(0, 40)}…` : text || row.kind;

  function gripKey(event: KeyboardEvent) {
    const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!offset) return;
    event.preventDefault();
    onStep(offset as -1 | 1);
  }

  return (
    <li data-row id={`recipe-row-${row.id}`} className={cx("recipe-line", row.kind, className)} style={style}>
      <button type="button" className="recipe-grip" aria-label={`move ${what}`} title="drag to move, or use the arrow keys"
        onPointerDown={onGrip} onKeyDown={gripKey}>⠿</button>
      {row.kind === "ingredient" ? (
        <div className="recipe-line-body">
          <button type="button" className="recipe-line-text" aria-expanded={open} onClick={onToggle}>
            {text}
            {!row.name && <span className="hint">no name, so search won&rsquo;t find it</span>}
          </button>
          {open && (
            <div className="recipe-edit-ingredient" onKeyDown={event => {
              // Enter here is done with this line, not save the recipe
              if (event.key !== "Enter" || event.metaKey || event.ctrlKey) return;
              event.preventDefault();
              onToggle();
            }}>
              <label>
                <span className="label">amount</span>
                <input value={row.quantity} placeholder="e.g. 1½ or 2–3" maxLength={60}
                  onChange={event => onChange({ ...row, quantity: event.target.value })} />
              </label>
              <label>
                <span className="label">unit</span>
                <select value={row.unit} onChange={event => onChange({ ...row, unit: event.target.value })}>
                  <option value="">none</option>
                  {recipeUnits.map(unit => <option key={unit} value={unit}>{unitLabels[unit] ?? unit}</option>)}
                </select>
              </label>
              <label className="recipe-edit-wide">
                <span className="label">what the recipe says</span>
                <input value={row.description} placeholder="e.g. olive oil, for roasting" maxLength={600}
                  onChange={event => onChange({ ...row, description: event.target.value })} />
              </label>
              <label className="recipe-edit-wide">
                <span className="label">plain name, for search</span>
                <input list="canonical-ingredients" value={row.name} placeholder="e.g. olive oil" maxLength={120}
                  onChange={event => onChange({ ...row, name: event.target.value })} />
              </label>
              <button type="button" className="btn" onClick={onToggle}>done</button>
            </div>
          )}
          {problem && <p role="alert" className="err">{problem}</p>}
        </div>
      ) : row.kind === "step" ? (
        <textarea className="recipe-line-body" aria-label="step" value={row.text} required maxLength={2000} rows={2}
          onChange={event => onChange({ ...row, text: event.target.value })} />
      ) : (
        <input className="recipe-line-body" aria-label="heading" value={row.text} required maxLength={200} placeholder="heading, e.g. for the sauce"
          onChange={event => onChange({ ...row, text: event.target.value })} />
      )}
      <button type="button" className="recipe-line-x" aria-label={`remove ${what}`} onClick={onRemove}>×</button>
    </li>
  );
}
