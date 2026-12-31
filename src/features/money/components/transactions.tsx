"use client";
import { memo, useCallback, useDeferredValue, useMemo, useState } from "react";
import { Status } from "@/components/sun";
import { Tabs } from "@/components/tabs";
import { dayText } from "@/lib/dates";
import { amountText, formatMoney, monthText } from "@/features/money/lib/statements";
import type { MoneyTransaction } from "@/lib/types";
import type { Books } from "@/features/money/lib/books";

// hidden: only what I've hidden. The others leave hidden things out, except
// in one friend's view, which shows everything split with them.
type Show = "all" | "shared" | "unshared" | "hidden";
const SHOWS: Show[] = ["all", "shared", "unshared", "hidden"];

const PAGE = 300;

// My transactions, month by month, with a search and a few filters. It keeps
// to itself (memo), so opening a dialog over it doesn't draw it all again.
export const Transactions = memo(function Transactions({
  books,
  friendId,
  onOpen,
  onSplit,
}: {
  books: Books;
  // only what's between me and this friend
  friendId: number | null;
  onOpen: (tx: MoneyTransaction) => void;
  onSplit: (txs: MoneyTransaction[]) => void;
}) {
  const { transactions, sharesOf, settledBy } = books;
  const [show, setShow] = useState<Show>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  // picking several to split together, by id; null when I'm not
  const [ticked, setTicked] = useState<ReadonlySet<number> | null>(null);
  const toggle = useCallback(
    (tx: MoneyTransaction) =>
      setTicked(ids => {
        const next = new Set(ids);
        if (!next.delete(tx.id)) next.add(tx.id);
        return next;
      }),
    [],
  );
  // the list catches up when typing pauses
  const q = useDeferredValue(query.trim().toLowerCase());

  // one friend: what's split with them, and the transfers they paid back with
  const between = useMemo(
    () =>
      friendId === null
        ? transactions
        : transactions.filter(tx => sharesOf.get(tx.id)?.some(s => s.friendId === friendId) || settledBy.get(tx.id) === friendId),
    [transactions, sharesOf, settledBy, friendId],
  );

  const counts = useMemo(() => {
    const visible = between.filter(tx => !tx.hidden || friendId !== null);
    const shared = visible.filter(tx => sharesOf.has(tx.id)).length;
    return { all: visible.length, shared, unshared: visible.length - shared, hidden: between.filter(tx => tx.hidden).length };
  }, [between, sharesOf, friendId]);

  const list = useMemo(
    () =>
      between.filter(tx => {
        const shares = sharesOf.get(tx.id);
        if (show === "hidden" ? !tx.hidden : tx.hidden && friendId === null) return false;
        if (show === "shared" && !shares) return false;
        if (show === "unshared" && shares) return false;
        return !q || tx.description.toLowerCase().includes(q);
      }),
    [between, sharesOf, show, friendId, q],
  );

  // newest first, as the server sorts them. Totals are over the whole filtered
  // month, not just the rows drawn so far.
  const months = useMemo(() => Map.groupBy(list, tx => tx.date.slice(0, 7)), [list]);

  function totals(txs: MoneyTransaction[]) {
    let spent = 0;
    let mine = 0;
    for (const tx of txs) {
      // a transfer paying a friend back isn't spending: what it paid for was
      if (tx.amount <= 0 || settledBy.has(tx.id) || (tx.hidden && show !== "hidden")) continue;
      // a friend-paid expense is already just my share
      const theirs = tx.paidBy !== null ? 0 : (sharesOf.get(tx.id) ?? []).reduce((n, s) => n + s.amount, 0);
      spent += tx.amount;
      mine += tx.amount - theirs;
    }
    return { spent, mine };
  }

  // what's ticked and still open to splitting (not once it has been)
  const chosen = ticked ? transactions.filter(tx => ticked.has(tx.id) && splittable(tx, books)) : [];
  const found = ticked && q ? list.filter(tx => splittable(tx, books)) : [];

  let room = limit;
  return (
    <>
      <div className="mn-controls">
        <Tabs
          label="show"
          options={SHOWS.filter(k => k !== "hidden" || counts.hidden || show === "hidden")}
          value={show}
          onPick={setShow}
          show={k => (
            <>
              {k === "unshared" ? "not shared" : k}
              <span className="cnt">{counts[k]}</span>
            </>
          )}
        />
        <input
          className="input mn-search"
          type="search"
          placeholder="search"
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            setLimit(PAGE);
          }}
        />
        {!ticked && (
          <button type="button" className="btn" onClick={() => setTicked(new Set())}>
            split several
          </button>
        )}
      </div>

      {!list.length && <p className="note">{friendId !== null && !between.length ? "nothing split with them yet" : "nothing matches."}</p>}
      {[...months].map(([ym, txs]) => {
        const rows = txs.slice(0, Math.max(0, room));
        room -= txs.length;
        if (!rows.length) return null;
        const { spent, mine } = totals(txs);
        return (
          <section key={ym} className="mn-month">
            <h2 className="shead">
              {monthText(ym)}
              {spent > 0 && (
                <span className="end">
                  {mine !== spent && `your share ${formatMoney(mine)} of `}
                  <span className="amount">{formatMoney(spent)}</span>
                </span>
              )}
            </h2>
            <ul className="lines">
              {rows.map(tx => (
                <Row key={tx.id} tx={tx} books={books} markHidden={show !== "hidden"} ticked={ticked?.has(tx.id)} onOpen={ticked ? toggle : onOpen} />
              ))}
            </ul>
          </section>
        );
      })}
      {list.length > limit && (
        <button type="button" className="btn mn-more" onClick={() => setLimit(n => n + PAGE)}>
          show more ({list.length - limit} left)
        </button>
      )}
      {ticked && (
        <div className="mn-split" role="region" aria-label="split several">
          <span aria-live="polite">
            {chosen.length ? (
              <>
                {chosen.length} picked · <b>{formatMoney(chosen.reduce((n, tx) => n + tx.amount, 0))}</b>
              </>
            ) : (
              "tap what you want to split"
            )}
          </span>
          {found.length > 0 && !found.every(tx => ticked.has(tx.id)) && (
            <button type="button" className="textlink" onClick={() => setTicked(new Set([...ticked, ...found.map(tx => tx.id)]))}>
              pick all {found.length} found
            </button>
          )}
          <span className="mn-split-end">
            <button type="button" className="btn" onClick={() => setTicked(null)}>
              done
            </button>
            <button type="button" className="btn good" disabled={!chosen.length} onClick={() => onSplit(chosen)}>
              split
            </button>
          </span>
        </div>
      )}
    </>
  );
});

// not split yet, mine to split, and not a friend paying me back
const splittable = (tx: MoneyTransaction, { sharesOf, settledBy }: Books) =>
  tx.paidBy === null && tx.amount !== 0 && !sharesOf.has(tx.id) && !settledBy.has(tx.id);

const Row = memo(function Row({
  tx,
  books,
  markHidden,
  ticked,
  onOpen,
}: {
  tx: MoneyTransaction;
  books: Books;
  markHidden: boolean;
  // set while picking several
  ticked?: boolean;
  onOpen: (tx: MoneyTransaction) => void;
}) {
  const { sharesOf, settledBy, nameOf } = books;
  const picking = ticked !== undefined;
  const back = settledBy.get(tx.id);
  const shares = sharesOf.get(tx.id);
  return (
    <li>
      <button
        type="button"
        className="mn-tx"
        aria-pressed={ticked}
        disabled={picking && !splittable(tx, books)}
        onClick={() => onOpen(tx)}
      >
        <span className="mn-date">{dayText(tx.date)}</span>
        <span className="mn-desc">
          {tx.description}
          {back !== undefined && (
            <span className="mn-who">
              <Status at="set" title={tx.amount < 0 ? "paid you back" : "you paid them back"}>
                {tx.amount < 0 ? "from" : "to"} {nameOf.get(back)}
              </Status>
            </span>
          )}
          {tx.documentId === null && <span className="tag mn-hidden">by hand</span>}
          {tx.hidden && markHidden && <span className="tag mn-hidden">hidden</span>}
          {shares && (
            <span className="mn-who">
              {shares.map(s => (
                <Status
                  key={s.id}
                  at={s.settledAt ? "set" : "rise"}
                  title={s.settledAt ? "settled" : s.amount < 0 ? "you owe them" : "owes you"}
                >
                  {s.amount < 0 && "you owe "}
                  {nameOf.get(s.friendId)} {formatMoney(Math.abs(s.amount))}
                </Status>
              ))}
            </span>
          )}
        </span>
        <span className={tx.amount < 0 ? "amount in" : "amount"}>{amountText(tx.amount)}</span>
      </button>
    </li>
  );
});
