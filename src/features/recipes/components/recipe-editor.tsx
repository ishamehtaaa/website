"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useRef, useState, type FormEvent } from "react";
import { flash } from "@/components/flash";
import { api } from "@/lib/api";
import { useSave } from "@/lib/hooks";
import { draftIngredient } from "@/features/recipes/lib/paste-recipe";
import { recipeTimeFields, type RecipeDraft } from "@/features/recipes/lib/recipe-draft";
import { cx } from "@/lib/text";
import { okToLeave, useUnsaved } from "@/lib/unsaved";
import type { getRecipe } from "@/features/recipes/server/recipes";
import { formatAmount, inferServings } from "@/features/recipes/lib/recipe-measurements.mjs";
import { EditorRow, rowProblem, type Row } from "./editor-row";
import { useReorder } from "@/features/recipes/lib/use-reorder";

type Recipe = NonNullable<ReturnType<typeof getRecipe>>;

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

function sectionLabel(row: Row | undefined) {
  if (row?.kind !== "heading") return null;
  switch (row.text.trim().toLowerCase()) {
    case "ingredients": return "Ingredients";
    case "method": return "Method";
    default: return null;
  }
}

type Section = "Ingredients" | "Method";
const kindOf = { Ingredients: "ingredient", Method: "step" } as const;

// where a section ends, headings just added to it included; -1 if there isn't one
function endOf(rows: Row[], section: Section) {
  let last = rows.findLastIndex(row => row.kind === kindOf[section] || sectionLabel(row) === section);
  if (last < 0) return -1;
  while (rows[last + 1]?.kind === "subheading") last++;
  return last + 1;
}

function moved(rows: Row[], from: number, to: number) {
  const next = [...rows];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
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
  const [open, setOpen] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [checked, setChecked] = useState(false);
  const requestId = useRef<string | undefined>(undefined);
  const { busy: saving, error, save } = useSave();
  const recipePath = recipe ? `/recipes/${recipe.id}` : "/recipes";
  const showDetails = !recipe || recipe.id.startsWith("paste-");

  // a pasted recipe being reviewed isn't saved anywhere yet either
  const now = JSON.stringify([title, servings, sourceUrl, author, notes, times, rows, typed]);
  const [opened] = useState(now);
  useUnsaved(!saving && (!recipe || now !== opened));

  function updateRow(row: Row) {
    setRows(previous => previous.map(item => item.id === row.id ? row : item));
  }

  // a row stays in its own section
  function range(from: number): [number, number] {
    const before = rows.findLastIndex((row, index) => index < from && sectionLabel(row));
    const after = rows.findIndex((row, index) => index > from && sectionLabel(row));
    return [before + 1, (after < 0 ? rows.length : after) - 1];
  }

  const { list, drag, start } = useReorder(range, (from, to) => setRows(previous => moved(previous, from, to)));

  function step(index: number, offset: -1 | 1) {
    const [first, last] = range(index);
    const to = index + offset;
    if (to < first || to > last) return;
    setRows(previous => moved(previous, index, to));
    const { id } = rows[index];
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`#recipe-row-${id} .recipe-grip`)?.focus());
  }

  function insert(into: Row[], row: Row, section: Section) {
    const end = endOf(into, section);
    if (end >= 0) return [...into.slice(0, end), row, ...into.slice(end)];
    const methodStart = into.findIndex(item => item.kind === "step" || sectionLabel(item) === "Method");
    const at = section === "Ingredients" && methodStart >= 0 ? methodStart : into.length;
    return [...into.slice(0, at), { id: nextId.current++, kind: "heading" as const, text: section }, row, ...into.slice(at)];
  }

  function add(kind: "step" | "subheading", section: Section) {
    const id = nextId.current++;
    setRows(insert(rows, { id, kind, text: "" }, section));
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`#recipe-row-${id} .recipe-line-body`)?.focus());
  }

  // the ingredient typed in the box, split into its parts and put on the list
  function withTyped() {
    const line = typed.trim();
    return line ? insert(rows, { ...draftIngredient(line), id: nextId.current++ }, "Ingredients") : rows;
  }

  function addTyped() {
    setRows(withTyped());
    setTyped("");
  }

  function remove(row: Row, index: number) {
    setRows(previous => previous.filter(item => item.id !== row.id));
    const run = () => setRows(previous => previous.some(item => item.id === row.id) ? previous : previous.toSpliced(index, 0, row));
    flash("removed", { ms: 6000, action: { label: "undo", run } });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // one typed but never added counts too
    const lines = withTyped();
    setRows(lines);
    setTyped("");
    const bad = lines.find(rowProblem);
    setChecked(true);
    if (bad) {
      setOpen(bad.id);
      requestAnimationFrame(() => {
        const input = document.querySelector<HTMLElement>(`#recipe-row-${bad.id} input`);
        input?.scrollIntoView({ block: "center" });
        input?.focus();
      });
      return;
    }
    save("couldn’t save the recipe.", async () => {
      const body = {
        title, servings, lines,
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

  const adders: Record<Section, React.ReactNode> = {
    Ingredients: (
      <>
        <input value={typed} maxLength={600} enterKeyHint="enter" aria-label="add an ingredient" placeholder="add an ingredient, e.g. 2 cups flour, sifted"
          onChange={event => setTyped(event.target.value)}
          onKeyDown={event => {
            if (event.key !== "Enter" || event.metaKey || event.ctrlKey) return;
            event.preventDefault();
            addTyped();
          }} />
        <button type="button" className="btn" disabled={!typed.trim()} onClick={addTyped}>add</button>
        <button type="button" className="btn" onClick={() => add("subheading", "Ingredients")}>+ heading</button>
      </>
    ),
    Method: (
      <>
        <button type="button" className="btn" onClick={() => add("step", "Method")}>+ step</button>
        <button type="button" className="btn" onClick={() => add("subheading", "Method")}>+ heading</button>
      </>
    ),
  };
  // each section's way to add more goes right under it, or last if it has none yet
  const adderAt = (index: number) => (["Ingredients", "Method"] as const)
    .filter(section => endOf(rows, section) === index)
    .map(section => <li key={section} className="recipe-edit-add">{adders[section]}</li>);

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
        <ol className={cx("recipe-edit-rows", drag && "dragging")} ref={list}>
          {rows.map((row, index) => {
            const section = sectionLabel(row);
            const mine = drag?.from === index;
            const landing = drag && !mine && drag.to === index && (drag.to > drag.from ? "land-after" : "land-before");
            return (
              <Fragment key={row.id}>
              {section ? <li data-row className="recipe-edit-section"><h2 className="shead">{section.toLowerCase()}</h2></li> : (
              <EditorRow row={row} open={open === row.id} problem={checked ? rowProblem(row) : null}
                className={cx(mine && "lifted", landing)}
                style={mine ? { transform: `translateY(${drag.dy}px)` } : undefined}
                onGrip={event => start(event, index)} onStep={offset => step(index, offset)} onChange={updateRow}
                onToggle={() => setOpen(open === row.id ? null : row.id)} onRemove={() => remove(row, index)} />
              )}
              {adderAt(index + 1)}
              </Fragment>
            );
          })}
          {adderAt(-1)}
        </ol>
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
