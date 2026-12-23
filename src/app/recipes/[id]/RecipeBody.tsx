"use client";

import Link from "next/link";
import { useState } from "react";
import type { getRecipe } from "@/server/recipes";
import { formatIngredient, inferServings } from "../../../../scripts/recipe-measurements.mjs";

type Line = NonNullable<ReturnType<typeof getRecipe>>["lines"][number];

// the editor's own two section names, in the site's lowercase; other headings as typed
const headingText = (text: string) => /^\s*(ingredients|method)\s*$/i.test(text) ? text.toLowerCase() : text;

export function RecipeBody({ lines, baseServings, archived }: { lines: Line[]; baseServings: number | null; archived: boolean }) {
  const [servings, setServings] = useState(baseServings?.toString() ?? "");
  const target = Number(servings);
  const ratio = baseServings && Number.isInteger(target) && target >= 1 && target <= 999 ? target / baseServings : 1;
  const blocks: { kind: Line["kind"]; items: Line[] }[] = [];
  for (const line of lines) {
    if (baseServings && inferServings([line])) continue;
    const previous = blocks.at(-1);
    if (previous?.kind === line.kind && (line.kind === "ingredient" || line.kind === "step")) {
      previous.items.push(line);
    } else {
      blocks.push({ kind: line.kind, items: [line] });
    }
  }

  function lineText(line: Line) {
    if (line.kind !== "ingredient") return line.text;
    const text = ratio !== 1 && line.amount !== null && line.description
      ? formatIngredient({ ...line, description: line.description }, ratio)
      : line.text;
    return line.name ? (
      <Link href={`/recipes?ingredient=${encodeURIComponent(line.name)}${archived ? "&view=archived" : ""}`} className="recipe-ingredient-link"
        title={`find recipes with ${line.name}`}>{text}</Link>
    ) : text;
  }

  return (
    <>
      {baseServings && (
        <div className="recipe-servings">
          <label className="label" htmlFor="scale-servings">servings</label>
          <input className="input" id="scale-servings" type="number" min={1} max={999} step={1}
            value={servings} onChange={event => setServings(event.target.value)} />
          {servings !== String(baseServings) && (
            <button className="btn" type="button" onClick={() => setServings(String(baseServings))}>
              reset to {baseServings}
            </button>
          )}
        </div>
      )}
      {ratio !== 1 && <p className="hint">measured ingredients are scaled. check amounts written in the directions.</p>}
      {blocks.map(({ kind, items: [first, ...rest] }) => {
        if (kind === "heading") return <h2 key={first.position} className="shead">{headingText(first.text)}</h2>;
        if (kind === "subheading") return <h3 key={first.position}>{first.text}</h3>;
        const List = kind === "step" ? "ol" : "ul";
        return <List key={first.position}>{[first, ...rest].map(line => <li key={line.position}>{lineText(line)}</li>)}</List>;
      })}
    </>
  );
}
