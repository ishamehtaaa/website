import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { getDb, t } from "@/db";
import type { FriendReport, MoneyFriend, MoneySplit, MoneyState, MoneyTransaction, PaidBack, ReportLine, StatementRow } from "@/lib/types";
import { describe, friendSafe, parseDate, type SourceField } from "@/features/money/lib/statements";
import { randomToken } from "@/server/auth";
import { HttpError, notFound, numberIn, requiredText } from "@/server/http";

// Money is owner-only (the routes check). Statements are parsed in the
// browser (features/money/lib/statements.ts); the server gets their rows, checks them and
// keeps them. Friends here are just names to split with.

const friendFields = { id: t.moneyFriends.id, name: t.moneyFriends.name, shareToken: t.moneyFriends.shareToken };

export function moneyState(): MoneyState {
  const db = getDb();
  return {
    documents: db.select().from(t.moneyDocuments).orderBy(desc(t.moneyDocuments.id)).all(),
    transactions: db
      .select()
      .from(t.moneyTransactions)
      .orderBy(desc(t.moneyTransactions.date), desc(t.moneyTransactions.id))
      .all(),
    friends: db
      .select(friendFields)
      .from(t.moneyFriends)
      .orderBy(asc(sql`lower(${t.moneyFriends.name})`))
      .all(),
    splits: db.select().from(t.moneySplits).all(),
  };
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

const MAX_ROWS = 20_000;

// SQLite takes so many values per statement: big lists go 500 at a time
function* chunks<T>(items: T[], size = 500): Generator<T[]> {
  for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
}
const MAX_CENTS = 100_000_000_00; // a hundred million dollars

const cents = (v: unknown, what: string) => {
  if (typeof v !== "number" || !Number.isSafeInteger(v)) throw new HttpError(400, `${what} must be whole cents`);
  return numberIn(v, -MAX_CENTS, MAX_CENTS, what);
};

// "YYYY-MM-DD", a real day
function day(v: unknown, what: string): string {
  if (typeof v !== "string" || parseDate(v) !== v) throw new HttpError(400, `bad ${what}`);
  return v;
}

function statementRow(v: unknown): StatementRow {
  if (!v || typeof v !== "object") throw new HttpError(400, "bad row");
  const r = v as Record<string, unknown>;
  return {
    date: day(r.date, "date in a row"),
    description: requiredText(r.description, 300, "description"),
    amount: cents(r.amount, "amount"),
    source: sourceFields(r.source),
  };
}

// a statement line: [field, value] pairs of short text
function sourceFields(v: unknown): SourceField[] {
  if (!Array.isArray(v) || !v.length) throw new HttpError(400, "bad statement line");
  return v.map(pair => {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(x => typeof x === "string")) {
      throw new HttpError(400, "bad statement line");
    }
    return [pair[0].slice(0, 100), pair[1].slice(0, 500)];
  });
}

// Which stored transaction a statement row is. By its statement line, as the
// bank wrote it: that never changes, where its description can (see
// redescribe). Values only, since what a field is called can differ between
// imports of one file (columns without names). Rows stored before lines were
// kept go by date, amount and description instead.
const lineKey = (date: string, amount: number, source: SourceField[]) =>
  `line|${date}|${amount}|${JSON.stringify(source.map(([, v]) => v))}`;
const bareKey = (date: string, amount: number, description: string) => `bare|${date}|${amount}|${description}`;

// Keep a statement's rows. Statements overlap (this month's export repeats
// last month's tail), so rows already stored are skipped. By count, not by
// kind: two identical coffees on one day are two rows, and a file that has
// both still adds the second. A row already stored without its statement
// line gets it from the new file.
export function importStatement(body: Record<string, unknown>) {
  const name = requiredText(body.name, 120, "name");
  if (!Array.isArray(body.rows) || !body.rows.length) throw new HttpError(400, "no transactions in that file");
  if (body.rows.length > MAX_ROWS) throw new HttpError(413, `that's more than ${MAX_ROWS} transactions`);
  const rows = body.rows.map(statementRow);

  const db = getDb();
  return db.transaction(tx => {
    const have = new Map<string, number[]>();
    for (const r of tx.select().from(t.moneyTransactions).where(isNotNull(t.moneyTransactions.documentId)).all()) {
      const k = r.source?.length ? lineKey(r.date, r.amount, r.source) : bareKey(r.date, r.amount, r.description);
      have.set(k, [...(have.get(k) ?? []), r.id]);
    }
    const fresh: StatementRow[] = [];
    let filled = 0;
    for (const r of rows) {
      if (have.get(lineKey(r.date, r.amount, r.source))?.shift() !== undefined) continue;
      const bare = have.get(bareKey(r.date, r.amount, r.description))?.shift();
      if (bare === undefined) fresh.push(r);
      else {
        tx.update(t.moneyTransactions).set({ source: r.source }).where(eq(t.moneyTransactions.id, bare)).run();
        filled++;
      }
    }
    const skipped = rows.length - fresh.length;
    if (!fresh.length) return { added: 0, skipped, filled };

    const doc = tx.insert(t.moneyDocuments).values({ name }).returning().get();
    for (const chunk of chunks(fresh)) {
      tx.insert(t.moneyTransactions)
        .values(chunk.map(r => ({ ...r, documentId: doc.id })))
        .run();
    }
    return { added: fresh.length, skipped, filled };
  });
}

// Rewrite a statement's descriptions from the chosen columns of each
// transaction's record. Ones imported before records were kept stay as they are.
export function redescribe(documentId: number, body: Record<string, unknown>) {
  const { columns } = body;
  if (!Array.isArray(columns) || !columns.every(c => typeof c === "string" && c.length <= 100)) {
    throw new HttpError(400, "bad columns");
  }
  const db = getDb();
  if (!db.select({ id: t.moneyDocuments.id }).from(t.moneyDocuments).where(eq(t.moneyDocuments.id, documentId)).get()) throw notFound();
  db.transaction(tx => {
    for (const r of tx
      .select({ id: t.moneyTransactions.id, source: t.moneyTransactions.source })
      .from(t.moneyTransactions)
      .where(eq(t.moneyTransactions.documentId, documentId))
      .all()) {
      if (!r.source?.length) continue;
      tx.update(t.moneyTransactions)
        .set({ description: describe(r.source, columns) })
        .where(eq(t.moneyTransactions.id, r.id))
        .run();
    }
  });
}

// A statement, its transactions and their splits.
export function deleteDocument(id: number) {
  getDb().transaction(tx => {
    const ids = tx
      .select({ id: t.moneyTransactions.id })
      .from(t.moneyTransactions)
      .where(eq(t.moneyTransactions.documentId, id))
      .all()
      .map(r => r.id);
    for (const chunk of chunks(ids)) {
      tx.delete(t.moneySplits).where(inArray(t.moneySplits.transactionId, chunk)).run();
      // what a removed transfer paid back stays paid back
      tx.update(t.moneySplits).set({ paidWith: null }).where(inArray(t.moneySplits.paidWith, chunk)).run();
    }
    tx.delete(t.moneyTransactions).where(eq(t.moneyTransactions.documentId, id)).run();
    tx.delete(t.moneyDocuments).where(eq(t.moneyDocuments.id, id)).run();
  });
}

// A name no other friend has.
function friendName(value: unknown, id?: number): string {
  const name = requiredText(value, 60, "name");
  const same = getDb()
    .select({ id: t.moneyFriends.id, name: t.moneyFriends.name })
    .from(t.moneyFriends)
    .where(sql`lower(${t.moneyFriends.name}) = lower(${name})`)
    .get();
  if (same && same.id !== id) throw new HttpError(409, `${same.name} is already a friend`);
  return name;
}

export const addFriend = (body: Record<string, unknown>): MoneyFriend =>
  getDb().insert(t.moneyFriends).values({ name: friendName(body.name) }).returning(friendFields).get();

export function renameFriend(id: number, body: Record<string, unknown>) {
  const done = getDb().update(t.moneyFriends).set({ name: friendName(body.name, id) }).where(eq(t.moneyFriends.id, id)).run();
  if (!done.changes) throw notFound();
}

// A friend and every share of theirs, settled or not. Expenses they paid
// stay, as mine.
export function deleteFriend(id: number) {
  getDb().transaction(tx => {
    tx.delete(t.moneySplits).where(eq(t.moneySplits.friendId, id)).run();
    tx.update(t.moneyTransactions).set({ paidBy: null }).where(eq(t.moneyTransactions.paidBy, id)).run();
    tx.delete(t.moneyFriends).where(eq(t.moneyFriends.id, id)).run();
  });
}

// ---- expenses added by hand ----

// { date, description, amount, paidBy }: amount is what I spent, or with
// paidBy (a friend), my share of what they paid, which I then owe them.
function expenseInput(tx: Tx, body: Record<string, unknown>) {
  const amount = cents(body.amount, "amount");
  if (amount <= 0) throw new HttpError(400, "the amount has to be more than $0");
  const { paidBy } = body;
  if (paidBy != null && !Number.isSafeInteger(paidBy)) throw new HttpError(400, "bad friend");
  if (paidBy != null && !tx.select({ id: t.moneyFriends.id }).from(t.moneyFriends).where(eq(t.moneyFriends.id, paidBy as number)).get()) {
    throw new HttpError(400, "unknown friend");
  }
  return {
    date: day(body.date, "date"),
    description: requiredText(body.description, 300, "description"),
    amount,
    paidBy: (paidBy as number | null | undefined) ?? null,
  };
}

// what I owe the friend who paid: one split of -amount, open
const debt = (tx: Tx, transactionId: number, friendId: number, amount: number) =>
  tx.insert(t.moneySplits).values({ transactionId, friendId, amount: -amount }).run();

export function addExpense(body: Record<string, unknown>) {
  getDb().transaction(tx => {
    const e = expenseInput(tx, body);
    const { id } = tx.insert(t.moneyTransactions).values(e).returning({ id: t.moneyTransactions.id }).get();
    if (e.paidBy !== null) debt(tx, id, e.paidBy, e.amount);
  });
}

function handAdded(tx: Tx, id: number) {
  const found = tx.select().from(t.moneyTransactions).where(eq(t.moneyTransactions.id, id)).get();
  if (!found) throw notFound();
  if (found.documentId !== null) throw new HttpError(400, "that came from a statement: only expenses added by hand change");
  return found;
}

// Change an expense added by hand. What I owe for it stays settled only if
// who paid and how much stay the same; a friend-paid one is split with no one
// else, and one I paid keeps its shares.
export function editExpense(id: number, body: Record<string, unknown>) {
  getDb().transaction(tx => {
    const old = handAdded(tx, id);
    const e = expenseInput(tx, body);
    tx.update(t.moneyTransactions).set(e).where(eq(t.moneyTransactions.id, id)).run();
    if (old.paidBy === e.paidBy && old.amount === e.amount) return;
    if (old.paidBy !== null || e.paidBy !== null) tx.delete(t.moneySplits).where(eq(t.moneySplits.transactionId, id)).run();
    if (e.paidBy !== null) debt(tx, id, e.paidBy, e.amount);
  });
}

export function deleteExpense(id: number) {
  getDb().transaction(tx => {
    handAdded(tx, id);
    tx.delete(t.moneySplits).where(eq(t.moneySplits.transactionId, id)).run();
    tx.delete(t.moneyTransactions).where(eq(t.moneyTransactions.id, id)).run();
  });
}

// Who owes what for one transaction, replacing whatever was there; no shares
// = not shared. A share that comes back unchanged stays settled if it was.
export function setShares(transactionId: number, body: Record<string, unknown>): MoneySplit[] {
  if (!Array.isArray(body.shares)) throw new HttpError(400, "shares must be a list");
  const shares = body.shares.map(v => {
    const s = (v ?? {}) as Record<string, unknown>;
    if (typeof s.friendId !== "number" || !Number.isSafeInteger(s.friendId)) throw new HttpError(400, "bad friend");
    const amount = cents(s.amount, "share");
    if (!amount) throw new HttpError(400, "a share can't be $0");
    return { friendId: s.friendId, amount };
  });
  if (new Set(shares.map(s => s.friendId)).size !== shares.length) throw new HttpError(400, "a friend is in there twice");

  const db = getDb();
  return db.transaction(tx => {
    const found = tx.select({ paidBy: t.moneyTransactions.paidBy }).from(t.moneyTransactions).where(eq(t.moneyTransactions.id, transactionId)).get();
    if (!found) throw notFound();
    if (found.paidBy !== null) throw new HttpError(400, "a friend paid this one: change it instead");
    const ids = shares.map(s => s.friendId);
    if (ids.length) {
      const known = tx.select({ id: t.moneyFriends.id }).from(t.moneyFriends).where(inArray(t.moneyFriends.id, ids)).all();
      if (known.length !== ids.length) throw new HttpError(400, "unknown friend");
    }
    const before = new Map(
      tx.select().from(t.moneySplits).where(eq(t.moneySplits.transactionId, transactionId)).all().map(s => [s.friendId, s]),
    );
    tx.delete(t.moneySplits).where(eq(t.moneySplits.transactionId, transactionId)).run();
    if (shares.length) {
      tx.insert(t.moneySplits)
        .values(
          shares.map(s => {
            const old = before.get(s.friendId);
            const kept = old?.amount === s.amount;
            return { transactionId, ...s, settledAt: kept ? old.settledAt : null, paidWith: kept ? old.paidWith : null };
          }),
        )
        .run();
    }
    return tx.select().from(t.moneySplits).where(eq(t.moneySplits.transactionId, transactionId)).all();
  });
}

// Several at once: all of them, or none if any won't go.
export function setManyShares(body: Record<string, unknown>): MoneySplit[] {
  const list = body.transactions;
  if (!Array.isArray(list) || !list.length || list.length > 1000) throw new HttpError(400, "transactions must be a list of up to 1000");
  return getDb().transaction(() =>
    list.flatMap(v => {
      const { id, shares } = (v ?? {}) as Record<string, unknown>;
      if (typeof id !== "number" || !Number.isSafeInteger(id)) throw new HttpError(400, "bad transaction");
      return setShares(id, { shares });
    }),
  );
}

// We're square on some of what's open between us (splitIds; all of it when
// left out), maybe with a transfer in my statements (paidWith): money in when
// they paid me back, money out when I paid them. The transfer then stands
// for that payment, and a transfer out doesn't count as my spending.
export function settleUp(friendId: number, body: Record<string, unknown>): MoneySplit[] {
  const { splitIds, paidWith } = body;
  if (splitIds !== undefined && (!Array.isArray(splitIds) || !splitIds.every(Number.isSafeInteger))) {
    throw new HttpError(400, "bad splits");
  }
  if (paidWith != null && !Number.isSafeInteger(paidWith)) throw new HttpError(400, "bad transfer");

  const db = getDb();
  return db.transaction(tx => {
    if (!tx.select({ id: t.moneyFriends.id }).from(t.moneyFriends).where(eq(t.moneyFriends.id, friendId)).get()) throw notFound();
    const open = new Map(
      tx
        .select({ id: t.moneySplits.id, amount: t.moneySplits.amount })
        .from(t.moneySplits)
        .where(and(eq(t.moneySplits.friendId, friendId), isNull(t.moneySplits.settledAt)))
        .all()
        .map(r => [r.id, r.amount]),
    );
    const ids = (splitIds as number[] | undefined) ?? [...open.keys()];
    if (!ids.length) throw new HttpError(400, "nothing to settle");
    if (ids.some(id => !open.has(id))) throw new HttpError(400, "some of those aren't theirs to settle");

    if (paidWith != null) {
      // what they owe me on these, net
      const owed = ids.reduce((n, id) => n + open.get(id)!, 0);
      const transfer = tx
        .select({ amount: t.moneyTransactions.amount, documentId: t.moneyTransactions.documentId })
        .from(t.moneyTransactions)
        .where(eq(t.moneyTransactions.id, paidWith as number))
        .get();
      if (!transfer?.documentId) throw new HttpError(400, "that transfer isn't in a statement");
      if (!owed) throw new HttpError(400, "those come to $0: there's nothing to pay with a transfer");
      if (owed > 0 && transfer.amount >= 0) throw new HttpError(400, "that's not money in");
      if (owed < 0 && transfer.amount <= 0) throw new HttpError(400, "that's not money out");
      const other = tx
        .select({ id: t.moneySplits.id })
        .from(t.moneySplits)
        .where(and(eq(t.moneySplits.paidWith, paidWith as number), sql`${t.moneySplits.friendId} != ${friendId}`))
        .get();
      if (other) throw new HttpError(409, "that transfer already paid back someone else");
    }

    for (const chunk of chunks(ids)) {
      tx.update(t.moneySplits)
        .set({ settledAt: sql`(datetime('now'))`, paidWith: (paidWith as number | null | undefined) ?? null })
        .where(inArray(t.moneySplits.id, chunk))
        .run();
    }
    return tx.select().from(t.moneySplits).all();
  });
}

// A transfer linked by mistake: what it paid back is open again.
export function unlinkPayment(transactionId: number): MoneySplit[] {
  const db = getDb();
  const n = db
    .update(t.moneySplits)
    .set({ settledAt: null, paidWith: null })
    .where(eq(t.moneySplits.paidWith, transactionId))
    .run().changes;
  if (!n) throw notFound();
  return db.select().from(t.moneySplits).all();
}

// Hide a transaction from my list and totals, or bring it back.
export function setHidden(id: number, body: Record<string, unknown>): MoneyTransaction {
  if (typeof body.hidden !== "boolean") throw new HttpError(400, "hidden must be true or false");
  const tx = getDb()
    .update(t.moneyTransactions)
    .set({ hidden: body.hidden })
    .where(eq(t.moneyTransactions.id, id))
    .returning()
    .get();
  if (!tx) throw notFound();
  return tx;
}

// ---- a friend's report: a read-only page at /owed/<token> ----

// A fresh link (any older one stops working), or null to stop sharing.
export function setReportLink(friendId: number, on: boolean): string | null {
  const token = on ? randomToken() : null;
  const done = getDb()
    .update(t.moneyFriends)
    .set({ shareToken: token })
    .where(eq(t.moneyFriends.id, friendId))
    .returning({ id: t.moneyFriends.id })
    .get();
  if (!done) throw notFound();
  return token;
}

// What the friend holding this link owes me and for what, newest first.
// Hidden transactions are in it: hiding only tidies my own list.
export function friendReport(token: string): FriendReport | null {
  const db = getDb();
  const friend = db.select().from(t.moneyFriends).where(eq(t.moneyFriends.shareToken, token)).get();
  if (!friend) return null;
  const transfer = alias(t.moneyTransactions, "transfer");
  const lines = db
    .select({
      date: t.moneyTransactions.date,
      description: t.moneyTransactions.description,
      total: t.moneyTransactions.amount,
      share: t.moneySplits.amount,
      theyPaid: sql<boolean>`${t.moneyTransactions.paidBy} is not null`.mapWith(Boolean),
      settledAt: t.moneySplits.settledAt,
      source: t.moneyTransactions.source,
      paidId: transfer.id,
      paidDate: transfer.date,
      paidAmount: transfer.amount,
    })
    .from(t.moneySplits)
    .innerJoin(t.moneyTransactions, eq(t.moneyTransactions.id, t.moneySplits.transactionId))
    .leftJoin(transfer, eq(transfer.id, t.moneySplits.paidWith))
    .where(eq(t.moneySplits.friendId, friend.id))
    .orderBy(desc(t.moneyTransactions.date), desc(t.moneyTransactions.id))
    .all();
  // only what a friend may see of each statement line leaves the server
  // (and of their transfer, only when and how much)
  const open: ReportLine[] = [];
  const paid = new Map<number | null, PaidBack>();
  for (const { settledAt, source, paidId, paidDate, paidAmount, ...l } of lines) {
    const line = { ...l, record: friendSafe(source) };
    if (!settledAt) open.push(line);
    else {
      if (!paid.has(paidId)) {
        const transfer = paidId === null ? null : { date: paidDate!, amount: Math.abs(paidAmount!), fromThem: paidAmount! < 0 };
        paid.set(paidId, { transfer, lines: [] });
      }
      paid.get(paidId)!.lines.push(line);
    }
  }
  // newest transfer first, what no transfer is linked to last
  const paidBack = [...paid]
    .sort(([a, x], [b, y]) => (a === null ? 1 : b === null ? -1 : y.transfer!.date.localeCompare(x.transfer!.date) || b - a))
    .map(([, p]) => p);
  return { name: friend.name, open, paidBack };
}
