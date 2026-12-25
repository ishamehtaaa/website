"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useSave } from "@/lib/hooks";
import { recipeTimeFields, type RecipeDraft, type RecipeDraftRow } from "@/lib/recipe-draft";
import { okToLeave, useUnsaved } from "@/lib/unsaved";
import type { getRecipe } from "@/server/recipes";
import { formatAmount, inferServings, recipeUnits } from "../../../scripts/recipe-measurements.mjs";

type Recipe = NonNullable<ReturnType<typeof getRecipe>>;
type Row = { id: number } & RecipeDraftRow;

function toRow(line: Recipe["lines"][number]): Row {
  if (line.kind !== "ingredient") return { id: line.position, kind: line.kind, text: line.text };
  return {
    id: line.position,
    kind: "ingredient",
    name: line.name ?? "",
    quantity: formatAmount(line.amount, line.amountMax),
    unit: line.unit ?? "",
    description: line.description ?? line.text,
  };
}

const unitLabels: Record<string, string> = { g: "g · grams", kg: "kg · kilograms", ml: "mL · milliliters", l: "L · liters", tsp: "tsp · teaspoons", tbsp: "tbsp · tablespoons", oz: "oz · ounces", lb: "lb · pounds" };

function sectionLabel(row: Row | undefined) {
  if (row?.kind !== "heading") return null;
  switch (row.text.trim().toLowerCase()) {
    case "ingredients": return "Ingredients";
    case "method": return "Method";
    default: return null;
  }
}

type EditorProps = { ingredientNames: string[] } & (
  | { recipe: Recipe; draft?: never }
  | { draft: RecipeDraft; recipe?: never }
);

export function RecipeEditor({ recipe, draft, ingredientNames }: EditorProps) {
  const router = useRouter();
  const initial = recipe ?? draft;
  const [title, setTitle] = useState(initial.title);
  const [servings, setServings] = useState(initial.servings?.toString() ?? "");
  const [sourceUrl, setSourceUrl] = useState(initial.sourceUrl);
  const [author, setAuthor] = useState(initial.details?.author ?? "");
  const [notes, setNotes] = useState(initial.details?.notes ?? "");
  const [times, setTimes] = useState(() => Object.fromEntries(recipeTimeFields.map(({ key }) =>
    [key, initial.details?.[key]?.toString() ?? ""])));
  const [rows, setRows] = useState(() => recipe ? recipe.lines
    .filter(line => recipe.servings === null || (line.kind !== "heading" && line.kind !== "subheading")
      || inferServings([line]) !== recipe.servings)
    .map(toRow) : draft?.lines.map((line, id) => ({ ...line, id })) ?? []);
  const nextId = useRef(Math.max(-1, ...rows.map(row => row.id)) + 1);
  const requestId = useRef<string | undefined>(undefined);
  const { busy: saving, error, save } = useSave();
  const recipePath = recipe ? `/recipes/${recipe.id}` : "/recipes";
  const showDetails = !recipe || recipe.id.startsWith("paste-");

  // a pasted recipe being reviewed isn't saved anywhere yet either
  const now = JSON.stringify([title, servings, sourceUrl, author, notes, times, rows]);
  const [opened] = useState(now);
  useUnsaved(!saving && (!recipe || now !== opened));

  function updateRow(row: Row) {
    setRows(previous => previous.map(item => item.id === row.id ? row : item));
  }

  function move(index: number, offset: number) {
    setRows(previous => {
      const next = [...previous];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
  }

  function add(kind: Row["kind"]) {
    const rowId = nextId.current++;
    const headingId = nextId.current++;
    const row: Row = kind === "ingredient"
      ? { id: rowId, kind, name: "", quantity: "", unit: "", description: "" }
      : { id: rowId, kind, text: "" };
    setRows(previous => {
      if (kind === "heading" || kind === "subheading") return [...previous, row];
      const label = kind === "ingredient" ? "Ingredients" : "Method";
      const last = previous.findLastIndex(item => item.kind === kind || sectionLabel(item) === label);
      if (last >= 0) return [...previous.slice(0, last + 1), row, ...previous.slice(last + 1)];
      const methodStart = previous.findIndex(item => item.kind === "step" || sectionLabel(item) === "Method");
      const at = kind === "ingredient" && methodStart >= 0 ? methodStart : previous.length;
      return [...previous.slice(0, at), { id: headingId, kind: "heading", text: label }, row, ...previous.slice(at)];
    });
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`#recipe-row-${rowId} input, #recipe-row-${rowId} textarea`)?.focus());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save("couldn’t save the recipe.", async () => {
      const body = {
        title, servings, lines: rows,
        ...(showDetails && { sourceUrl, details: { author, notes, ...times } }),
      };
      if (recipe) {
        await api(`/api/recipes/${recipe.id}`, { method: "PUT", body: { ...body, revision: recipe.revision } });
        router.replace(recipePath);
      } else {
        requestId.current ??= crypto.randomUUID();
        const { id } = await api<{ id: string }>("/api/recipes", { body: { ...body, requestId: requestId.current } });
        router.replace(`/recipes/${id}`);
      }
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="form">
      <fieldset disabled={saving} className="recipe-fields">
        <div className="recipe-edit-summary">
          <label>
            <span className="label">recipe name</span>
            <input value={title} onChange={event => setTitle(event.target.value)} required maxLength={180} />
          </label>
          <label>
            <span className="label">base servings</span>
            <input type="number" min={1} max={999} step={1} value={servings} placeholder="unknown"
              onChange={event => setServings(event.target.value)} />
          </label>
        </div>
        {showDetails && (
          <div className="recipe-edit-details">
            <label>
              <span className="label">source url</span>
              <input type="url" value={sourceUrl} maxLength={2048} placeholder="https://"
                onChange={event => setSourceUrl(event.target.value)} />
            </label>
            <label>
              <span className="label">author</span>
              <input value={author} maxLength={160} onChange={event => setAuthor(event.target.value)} />
            </label>
            <div className="recipe-edit-times">
              {recipeTimeFields.map(({ key, label }) => (
                <label key={key}>
                  <span className="label">{label.toLowerCase()} (min)</span>
                  <input type="number" min={1} max={10_080} step={1} value={times[key]}
                    onChange={event => setTimes(previous => ({ ...previous, [key]: event.target.value }))} />
                </label>
              ))}
            </div>
          </div>
        )}
        <datalist id="canonical-ingredients">
          {ingredientNames.map(name => <option key={name} value={name} />)}
        </datalist>
        <ol className="recipe-edit-rows">
          {rows.map((row, index) => {
            const section = sectionLabel(row);
            if (section) return <li className="recipe-edit-section" key={row.id}><h2 className="shead">{section.toLowerCase()}</h2></li>;
            return (
              <li key={row.id} id={`recipe-row-${row.id}`}>
                <div className="recipe-edit-head">
                  <span>{row.kind}</span>
                  <div className="recipe-edit-buttons">
                    <button type="button" className="btn" aria-label={`move row ${index + 1} up`} disabled={index === 0 || !!sectionLabel(rows[index - 1])}
                      onClick={() => move(index, -1)}>↑</button>
                    <button type="button" className="btn" aria-label={`move row ${index + 1} down`} disabled={index === rows.length - 1 || !!sectionLabel(rows[index + 1])}
                      onClick={() => move(index, 1)}>↓</button>
                    <button type="button" className="btn" aria-label={`remove row ${index + 1}`}
                      onClick={() => setRows(previous => previous.filter(item => item.id !== row.id))}>remove</button>
                  </div>
                </div>
                {row.kind === "ingredient" ? (
                  <div className="recipe-edit-ingredient">
                    <label>
                      <span className="label">ingredient name</span>
                      <input list="canonical-ingredients" value={row.name} placeholder="e.g. olive oil" maxLength={120}
                        onChange={event => updateRow({ ...row, name: event.target.value })} />
                    </label>
                    <label>
                      <span className="label">amount</span>
                      <input value={row.quantity} placeholder="e.g. 1½ or 2–3" maxLength={60}
                        onChange={event => updateRow({ ...row, quantity: event.target.value })} />
                    </label>
                    <label>
                      <span className="label">unit</span>
                      <select value={row.unit} onChange={event => updateRow({ ...row, unit: event.target.value })}>
                        <option value="">none</option>
                        {recipeUnits.map(unit => <option key={unit} value={unit}>{unitLabels[unit] ?? unit}</option>)}
                      </select>
                    </label>
                    <label className="recipe-edit-description">
                      <span className="label">cooking description</span>
                      <input value={row.description} placeholder="e.g. olive oil, for roasting" maxLength={600}
                        onChange={event => updateRow({ ...row, description: event.target.value })} />
                    </label>
                  </div>
                ) : (
                  <label>
                    <span className="label">{row.kind === "step" ? "directions" : "heading text"}</span>
                    {row.kind === "step"
                      ? <textarea value={row.text} required maxLength={2000} rows={2}
                          onChange={event => updateRow({ ...row, text: event.target.value })} />
                      : <input value={row.text} required maxLength={200}
                          onChange={event => updateRow({ ...row, text: event.target.value })} />}
                  </label>
                )}
              </li>
            );
          })}
        </ol>
        <div className="recipe-edit-buttons">
          <button type="button" className="btn" onClick={() => add("ingredient")}>add ingredient</button>
          <button type="button" className="btn" onClick={() => add("step")}>add step</button>
          <button type="button" className="btn" onClick={() => add("subheading")}>add heading</button>
        </div>
        {showDetails && (
          <label>
            <span className="label">notes</span>
            <textarea value={notes} maxLength={4000} rows={3} onChange={event => setNotes(event.target.value)} />
          </label>
        )}
        <div className="form-actions stick">
          {error && <p role="alert" className="err">{error}</p>}
          <button type="submit" className="btn primary plank">{saving ? "saving…" : "save recipe"}</button>
          <Link className="btn" href={recipePath} onNavigate={event => !okToLeave() && event.preventDefault()}>cancel</Link>
        </div>
      </fieldset>
    </form>
  );
}
