// Reading bank and card statements: CSV exports (every bank's columns differ,
// so we guess which column is which and let the upload dialog correct it) and
// OFX/QFX files (one fixed format). Pure, so the dialog previews a file before
// anything is sent, and the server never sees the raw file.
//
// Amounts are integer cents, positive = money spent, negative = money in
// (refunds, payments, pay).

// source: the statement's own line for it, field by field, as the bank wrote it
export type SourceField = [field: string, value: string];
export type StatementRow = { date: string; description: string; amount: number; source?: SourceField[] };

// The parts of a statement line a friend may see in their report: not account
// numbers, emails, ids, running balances, or my own notes and tags.
const PRIVATE_FIELD = /account.?(number|num|no\b|#)|acct|e-?mail|(^|[_\s])id$|^id\b|fitid|balance|notes?$|tags?$/i;
export const friendSafe = (source: SourceField[] | null | undefined): SourceField[] =>
  (source ?? []).filter(([k]) => !PRIVATE_FIELD.test(k));

// ---- money as text ----

export function formatMoney(cents: number, { sign = false } = {}): string {
  const abs = (Math.abs(cents) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${cents < 0 ? "−" : sign && cents > 0 ? "+" : ""}$${abs}`;
}

// a transaction's amount: spending reads plain, money in reads "+$…"
export const amountText = (cents: number) => (cents < 0 ? `+${formatMoney(-cents)}` : formatMoney(cents));

// "$1,234.56", "-12.50", "(12.50)", "12.50-", "1234" → cents; null if it isn't money.
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) [negative, s] = [true, s.slice(1, -1)];
  s = s.replace(/[$€£\s,]|[A-Z]{3}$|^[A-Z]{3}/g, "");
  if (s.startsWith("-") || s.startsWith("−")) [negative, s] = [!negative, s.slice(1)];
  else if (s.endsWith("-")) [negative, s] = [!negative, s.slice(0, -1)];
  else if (s.startsWith("+")) s = s.slice(1);
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const cents = Math.round(parseFloat(s) * 100);
  return negative ? -cents : cents;
}

// ---- dates ----

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

function ymd(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

const SLASH = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/;

// → "YYYY-MM-DD", or null. `dayFirst` settles 03/04/2026 (see slashDates).
export function parseDate(raw: string, dayFirst = false): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/) || s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  if ((m = s.match(SLASH))) return dayFirst ? ymd(+m[3], +m[2], +m[1]) : ymd(+m[3], +m[1], +m[2]);
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  // "15 Dec 2026", "15-Dec-26"
  if ((m = s.match(/^(\d{1,2})[ -]([a-z]{3,})\.?[ ,-]+(\d{2}|\d{4})$/i)) && month(m[2])) return ymd(+m[3], month(m[2]), +m[1]);
  // "Dec 15, 2026"
  if ((m = s.match(/^([a-z]{3,})\.? (\d{1,2}),? (\d{4})$/i)) && month(m[1])) return ymd(+m[3], month(m[1]), +m[2]);
  return null;
}

// For a column of 03/04/2026-style dates: is it day/month (some day > 12 in
// the first place), month/day (> 12 in the second), or can't tell. North
// American banks write month/day, so that's the default.
export function slashDates(values: string[]): { slash: boolean; ambiguous: boolean; dayFirst: boolean } {
  let slash = false;
  for (const v of values) {
    const m = v.trim().match(SLASH);
    if (!m) continue;
    slash = true;
    if (+m[1] > 12) return { slash, ambiguous: false, dayFirst: true };
    if (+m[2] > 12) return { slash, ambiguous: false, dayFirst: false };
  }
  return { slash, ambiguous: slash, dayFirst: false };
}

// ---- CSV ----

// RFC 4180: quoted fields may hold commas, newlines and doubled quotes. Blank
// lines are dropped. Tab-separated files (and spreadsheet copies) work too:
// whichever of tab or comma the first line has more of separates fields.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  const first = src.slice(0, src.search(/\r|\n|$/));
  const sep = first.split("\t").length > first.split(",").length ? "\t" : ",";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      if (row.some(f => f.trim())) rows.push(row);
      (row = []), (field = "");
    } else field += c;
  }
  row.push(field);
  if (row.some(f => f.trim())) rows.push(row);
  return rows;
}

// Which column is which. amount is one signed column; debit/credit are a
// pair (money out / money in) instead. chargesNegative: in the amount column,
// spending is written negative (bank accounts) rather than positive (most
// credit cards). fallback: what a row is called when its description
// columns are empty (interest, fees and payments often have no merchant).
export type CsvMapping = {
  header: boolean;
  date: number;
  description: number[];
  fallback: number | null;
  amount: number | null;
  debit: number | null;
  credit: number | null;
  chargesNegative: boolean;
  dayFirst: boolean;
};

const width = (table: string[][]) => Math.max(0, ...table.map(r => r.length));
const column = (table: string[][], i: number) => table.map(r => r[i] ?? "").filter(v => v.trim());
const share = (values: string[], ok: (v: string) => boolean) =>
  values.length ? values.filter(ok).length / values.length : 0;

export function columnNames(table: string[][], m: Pick<CsvMapping, "header">): string[] {
  return Array.from({ length: width(table) }, (_, i) =>
    (m.header && table[0][i]?.trim()) || `column ${i + 1}`,
  );
}

export function guessMapping(table: string[][]): CsvMapping {
  // a header row is one where nothing parses as a date or as money
  const header = !!table[0] && table[0].every(c => !parseDate(c) && parseAmount(c) === null);
  const body = header ? table.slice(1) : table;
  const names = header ? table[0].map(h => h.trim().toLowerCase()) : [];
  const cols = Array.from({ length: width(table) }, (_, i) => i);
  const values = cols.map(i => column(body, i));

  const isDate = (i: number) => share(values[i], v => !!parseDate(v)) > 0.8;
  const isMoney = (i: number) => share(values[i], v => parseAmount(v) !== null) > 0.8 && !isDate(i);
  const named = (re: RegExp, ok: (i: number) => boolean) => cols.find(i => re.test(names[i] ?? "") && ok(i));

  const date =
    named(/^(transaction|trans\.?) ?date|^date$/, isDate) ?? named(/date/, isDate) ?? cols.find(isDate) ?? 0;

  // money columns, minus running balances
  const money = cols.filter(i => i !== date && isMoney(i) && !/balance/.test(names[i] ?? ""));
  let amount = named(/amount|^amt|^cad|\$$/, i => money.includes(i)) ?? null;
  let debit = named(/debit|withdraw|money out|paid out|charge/, i => money.includes(i)) ?? null;
  let credit = named(/credit|deposit|money in|paid in|payment/, i => money.includes(i)) ?? null;
  if (amount === null && (debit === null || credit === null)) {
    // no telling names (or no header): two columns that are rarely both filled
    // are out / in, and a lone one is the amount. A trailing extra one is the balance.
    const [a, b] = money;
    const both = b === undefined ? 1 : body.filter(r => r[a]?.trim() && r[b]?.trim()).length / Math.max(1, body.length);
    if (b !== undefined && both < 0.1) [debit, credit] = [a, b];
    else amount = a ?? null;
  }
  if (amount !== null) debit = credit = null;

  // never the description: which account, its number, emails, ids, currency
  // codes, times, categories (the account is already the statement's name)
  const ACCOUNTISH = /account|email|number|\bid\b|_id$|currency|time|categor|tags?$|status/;
  const codes = (i: number) => share(values[i], v => /^[A-Z]{3}$|^\d{1,2}:\d{2}/.test(v.trim())) > 0.8;
  const text = cols.filter(i => !isDate(i) && !isMoney(i) && i !== date && !codes(i) && !ACCOUNTISH.test(names[i] ?? ""));
  // who was paid first; a looser "name" only if nothing says merchant or payee
  let description = text.filter(i => /merchant|payee|desc|narrative|details|memo/.test(names[i] ?? ""));
  // "description" over "sub-description" (usually a phone number or city)
  if (description.some(i => !/sub/.test(names[i]))) description = description.filter(i => !/sub/.test(names[i]));
  if (!description.length) description = text.filter(i => /name|transaction$/.test(names[i] ?? ""));
  const fallback = text.find(i => /type/.test(names[i] ?? "") && !/sub/.test(names[i] ?? "")) ?? null;
  if (!description.length) {
    // the wordiest column left over
    const avg = (i: number) => values[i].reduce((n, v) => n + v.length, 0) / Math.max(1, values[i].length);
    const best = text.filter(i => i !== fallback).sort((x, y) => avg(y) - avg(x))[0];
    description = best === undefined ? [] : [best];
  }

  const amounts = amount === null ? [] : values[amount].map(parseAmount).filter((n): n is number => n !== null);
  const chargesNegative = amounts.filter(n => n < 0).length >= amounts.filter(n => n > 0).length;
  const { dayFirst } = slashDates(values[date] ?? []);
  return { header, date, description, fallback, amount, debit, credit, chargesNegative, dayFirst };
}

// The statement's transactions under a mapping. Rows that aren't one (totals,
// opening balances, notes) are skipped and counted.
export function csvRows(table: string[][], m: CsvMapping): { rows: StatementRow[]; skipped: number } {
  const rows: StatementRow[] = [];
  let skipped = 0;
  for (const r of m.header ? table.slice(1) : table) {
    const date = parseDate(r[m.date] ?? "", m.dayFirst);
    let amount: number | null = null;
    if (m.amount !== null) {
      const n = parseAmount(r[m.amount] ?? "");
      amount = n === null ? null : m.chargesNegative ? -n : n;
    } else if (m.debit !== null || m.credit !== null) {
      const out = m.debit === null ? null : parseAmount(r[m.debit] ?? "");
      const inn = m.credit === null ? null : parseAmount(r[m.credit] ?? "");
      if (out !== null || inn !== null) amount = Math.abs(out ?? 0) - Math.abs(inn ?? 0);
    }
    const description = m.description
      .map(i => r[i]?.trim() ?? "")
      .filter(Boolean)
      .join(" · ")
      .replace(/\s+/g, " ") || (m.fallback === null ? "" : (r[m.fallback]?.trim() ?? ""));
    if (!date || amount === null || amount === 0) skipped++;
    else {
      const names = columnNames(table, m);
      const source = r.map((v, i): SourceField => [names[i] ?? `column ${i + 1}`, v.trim()]).filter(([, v]) => v);
      rows.push({ date, description: description || "(no description)", amount, source });
    }
  }
  return { rows, skipped };
}

// ---- redoing descriptions ----

// A transaction's description from its statement record: the chosen
// columns' values, or else its type (interest and fees often have no
// merchant), the same way an import builds it.
export function describe(source: SourceField[], columns: string[]): string {
  const value = (name: string) => source.find(([f]) => f === name)?.[1] ?? "";
  const type = source.find(([f]) => /type/i.test(f) && !/sub/i.test(f))?.[1] ?? "";
  const joined = columns.map(value).filter(Boolean).join(" · ").replace(/\s+/g, " ");
  return (joined || type || "(no description)").slice(0, 300);
}

// The columns a statement's records have, in their order.
export function recordColumns(sources: SourceField[][]): string[] {
  const seen = new Set<string>();
  for (const s of sources) for (const [f] of s) seen.add(f);
  return [...seen];
}

// ---- OFX / QFX ----

export const isOfx = (text: string) => /<OFX>|OFXHEADER/i.test(text.slice(0, 2000));

const entities = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");

// OFX writes money in as positive, so spending flips to positive here.
export function parseOfx(text: string): { rows: StatementRow[]; skipped: number } {
  const rows: StatementRow[] = [];
  let skipped = 0;
  for (const block of text.split(/<STMTTRN>/i).slice(1)) {
    const tag = (name: string) => block.match(new RegExp(`<${name}>\\s*([^<\\r\\n]*)`, "i"))?.[1].trim() ?? "";
    const date = parseDate(tag("DTPOSTED").slice(0, 8));
    const amount = parseAmount(tag("TRNAMT"));
    const name = entities(tag("NAME"));
    const memo = entities(tag("MEMO"));
    const description = [name, memo && memo !== name ? memo : ""].filter(Boolean).join(" · ");
    if (!date || amount === null || amount === 0) skipped++;
    else {
      const source = [...block.matchAll(/<([A-Z0-9.]+)>\s*([^<\r\n]+)/gi)]
        .filter(x => !/^(STMTTRN|\/)/i.test(x[1]))
        .map((x): SourceField => [x[1].toUpperCase(), entities(x[2].trim())]);
      rows.push({ date, description: description || "(no description)", amount: -amount, source });
    }
  }
  return { rows, skipped };
}
