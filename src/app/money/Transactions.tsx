"use client";
import { memo, useDeferredValue, useMemo, useState } from "react";
import { Status } from "@/components/Sun";
import { Tabs } from "@/components/Tabs";
import { amountText, dayText, formatMoney, monthText } from "@/lib/statements";
import type { MoneyTransaction } from "@/lib/types";
import type { Books } from "./books";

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
}: {
  books: Books;
  // only what's between me and this friend
  friendId: number | null;
  onOpen: (tx: MoneyTransaction) => void;
}) {
  const { transactions, sharesOf, settledBy } = books;
  const [show, setShow] = useState<Show>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  // the list catches up when typing pauses
  const q = useDeferredValue(query.trim().toLowerCase());

  const counts = useMemo(() => {
    const visible = transactions.filter(tx => !tx.hidden);
    const shared = visible.filter(tx => sharesOf.has(tx.id)).length;
    return { all: visible.length, shared, unshared: visible.length - shared, hidden: transactions.length - visible.length };
  }, [transactions, sharesOf]);

  const list = useMemo(
    () =>
      transactions.filter(tx => {
        const shares = sharesOf.get(tx.id);
        if (show === "hidden" ? !tx.hidden : tx.hidden && friendId === null) return false;
        if (show === "shared" && !shares) return false;
        if (show === "unshared" && shares) return false;
        // one friend: what's split with them, and the transfers they paid back with
        if (friendId !== null && !shares?.some(s => s.friendId === friendId) && settledBy.get(tx.id) !== friendId) return false;
        return !q || tx.description.toLowerCase().includes(q);
      }),
    [transactions, sharesOf, settledBy, show, friendId, q],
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
      </div>

      {!list.length && <p className="note">nothing matches.</p>}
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
                <Row key={tx.id} tx={tx} books={books} markHidden={show !== "hidden"} onOpen={onOpen} />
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
    </>
  );
});

const Row = memo(function Row({
  tx,
  books: { sharesOf, settledBy, nameOf },
  markHidden,
  onOpen,
}: {
  tx: MoneyTransaction;
  books: Books;
  markHidden: boolean;
  onOpen: (tx: MoneyTransaction) => void;
}) {
  const back = settledBy.get(tx.id);
  const shares = sharesOf.get(tx.id);
  return (
    <li>
      <button type="button" className="mn-tx" onClick={() => onOpen(tx)}>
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
