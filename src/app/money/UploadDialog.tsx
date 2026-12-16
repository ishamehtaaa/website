"use client";
import { useMemo, useState, type DragEvent } from "react";
import { Field, Modal } from "@/components/Modal";
import {
  amountText,
  columnNames,
  csvRows,
  formatMoney,
  guessMapping,
  parseCsv,
  slashDates,
  spendingNegative,
  type CsvMapping,
} from "@/lib/statements";
import type { StatementRow } from "@/lib/types";

// The file is read and parsed right here in the browser, with a best guess at
// which column is which, shown as a preview you can correct. Only the
// resulting rows go to the server.
type Loaded = { file: string; table: string[][] };

const PREVIEW = 6;
const baseName = (file: string) => file.replace(/\.[^.]+$/, "");

export function UploadDialog({
  onImport,
  onCancel,
}: {
  onImport: (name: string, rows: StatementRow[]) => Promise<void>;
  onCancel: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [mapping, setMapping] = useState<CsvMapping | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  async function load(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.size > 10_000_000) return setError("that file is over 10 MB");
    if (/\.pdf$/i.test(file.name)) return setError("PDFs can't be read yet: download a CSV from your bank instead");
    const text = await file.text();
    const table = parseCsv(text);
    if (!table.length) return setError("that file is empty");
    setName(baseName(file.name));
    setMapping(guessMapping(table));
    setLoaded({ file: file.name, table });
  }

  const table = loaded?.table ?? null;
  const result = useMemo(() => (table && mapping ? csvRows(table, mapping) : null), [table, mapping]);
  const spent = result?.rows.reduce((n, r) => n + Math.max(0, r.amount), 0) ?? 0;
  const came = result?.rows.reduce((n, r) => n + Math.max(0, -r.amount), 0) ?? 0;

  async function submit() {
    if (!result?.rows.length || busy) return;
    setBusy(true);
    await onImport(name.trim() || baseName(loaded!.file), result.rows);
    setBusy(false);
  }

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    load(e.dataTransfer.files[0]);
  };

  return (
    <Modal
      title="add a statement"
      onSubmit={submit}
      onCancel={onCancel}
      actions={
        <>
          <button type="button" className="btn" onClick={onCancel}>
            cancel
          </button>
          <button type="submit" className="btn primary" disabled={!result?.rows.length || busy}>
            {busy ? "adding…" : result?.rows.length ? `add ${result.rows.length}` : "add"}
          </button>
        </>
      }
    >
      <div className="mn-upload">
        <label
          className={`mn-drop${over ? " over" : ""}`}
          onDragOver={e => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
        >
          <input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" onChange={e => load(e.target.files?.[0])} />
          <b>{loaded ? loaded.file : "choose a file"}</b>
          <span className="note">{loaded ? "or drop another" : "or drop it here · CSV"}</span>
        </label>
        {error && <p className="mn-error">{error}</p>}

        {table && mapping && <Columns table={table} mapping={mapping} onChange={setMapping} />}

        {result && (
          <>
            <p className="note">
              {result.rows.length} transactions
              {result.skipped > 0 && ` · ${result.skipped} rows skipped`} · spent {formatMoney(spent)} · in {formatMoney(came)}
            </p>
            {result.rows.length > 0 && (
              <table className="mn-preview">
                <tbody>
                  {result.rows.slice(0, PREVIEW).map((r, i) => (
                    <tr key={i}>
                      <td>{r.date}</td>
                      <td>{r.description}</td>
                      <td className={r.amount < 0 ? "in" : ""}>{amountText(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <Field label="call it">
              <input value={name} onChange={e => setName(e.target.value)} maxLength={120} />
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}

// The CSV's columns, as guessed, for fixing when the guess is wrong.
function Columns({ table, mapping: m, onChange }: { table: string[][]; mapping: CsvMapping; onChange: (m: CsvMapping) => void }) {
  const names = columnNames(table, m);
  const set = (patch: Partial<CsvMapping>) => onChange({ ...m, ...patch });
  const body = m.header ? table.slice(1) : table;
  const values = (i: number) => body.map(r => r[i] ?? "");
  const dates = slashDates(values(m.date));
  const options = names.map((n, i) => (
    <option key={i} value={i}>
      {n}
    </option>
  ));
  const optional = (v: number | null, patch: (i: number | null) => Partial<CsvMapping>) => (
    <select value={v ?? ""} onChange={e => set(patch(e.target.value === "" ? null : +e.target.value))}>
      <option value="">none</option>
      {options}
    </select>
  );

  return (
    <details className="mn-columns">
      <summary>columns</summary>
      <label className="check">
        <input type="checkbox" checked={m.header} onChange={e => set({ header: e.target.checked })} />
        the first row is column names
      </label>
      <Field label="date">
        <select
          value={m.date}
          onChange={e => set({ date: +e.target.value, dayFirst: slashDates(values(+e.target.value)).dayFirst })}
        >
          {options}
        </select>
      </Field>
      {dates.ambiguous && (
        <Field label="dates are written">
          <select value={m.dayFirst ? "dm" : "md"} onChange={e => set({ dayFirst: e.target.value === "dm" })}>
            <option value="md">month/day/year</option>
            <option value="dm">day/month/year</option>
          </select>
        </Field>
      )}
      <div className="field">
        <span>description</span>
        <div className="mn-cols">
          {names.map((n, i) => (
            <label key={i} className="check">
              <input
                type="checkbox"
                checked={m.description.includes(i)}
                onChange={e =>
                  set({ description: e.target.checked ? [...m.description, i].sort((a, b) => a - b) : m.description.filter(x => x !== i) })
                }
              />
              {n}
            </label>
          ))}
        </div>
      </div>
      <Field label="amounts are in">
        <select
          value={m.amount ?? "pair"}
          onChange={e =>
            e.target.value === "pair"
              ? set({ amount: null, debit: m.debit ?? m.amount, credit: m.credit })
              : set({ amount: +e.target.value, debit: null, credit: null, chargesNegative: spendingNegative(values(+e.target.value)) })
          }
        >
          {options}
          <option value="pair">separate out and in columns</option>
        </select>
      </Field>
      {m.amount === null ? (
        <>
          <Field label="money out">{optional(m.debit, i => ({ debit: i }))}</Field>
          <Field label="money in">{optional(m.credit, i => ({ credit: i }))}</Field>
        </>
      ) : (
        <label className="check">
          <input type="checkbox" checked={m.chargesNegative} onChange={e => set({ chargesNegative: e.target.checked })} />
          spending is negative in this file
        </label>
      )}
    </details>
  );
}
