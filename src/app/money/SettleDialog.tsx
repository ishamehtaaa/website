"use client";
import { useMemo, useState } from "react";
import { Field, Modal } from "@/components/Modal";
import { dayText, formatMoney } from "@/lib/statements";
import type { MoneyFriend, MoneySplit, MoneyTransaction } from "@/lib/types";

const MAX_TRANSFERS = 40;
// people round (52.98 owed, 53 sent): a transfer this close is the right amount
const CLOSE = 200;
const close = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) <= CLOSE;

// Settling up: for which things (all ticked to start), and with which
// transfer in my statements, if it's there: theirs to me when they owe me,
// mine to them when I owe them. Transfers that look right (their name in it,
// or within $2 of the amount) come first.
export function SettleDialog({
  friend,
  open,
  transactions,
  takenBy,
  onSettle,
  onCancel,
}: {
  friend: MoneyFriend;
  // what's open between us: their shares (positive), and what I owe (negative)
  open: MoneySplit[];
  transactions: MoneyTransaction[];
  // transfer id -> the friend it already settled up with
  takenBy: Map<number, number>;
  onSettle: (splitIds: number[], paidWith: number | null) => Promise<void>;
  onCancel: () => void;
}) {
  const byId = useMemo(() => new Map(transactions.map(tx => [tx.id, tx])), [transactions]);
  const [ticked, setTicked] = useState(() => new Set(open.map(s => s.id)));
  // net of what's ticked: positive, they owe me; negative, I owe them
  const total = open.filter(s => ticked.has(s.id)).reduce((n, s) => n + s.amount, 0);
  const toThem = total < 0;

  const transfers = useMemo(() => {
    const name = new RegExp(`\\b${friend.name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    const mentions = (tx: MoneyTransaction) => [tx.description, ...(tx.source ?? []).map(([, v]) => v)].some(v => name.test(v));
    const score = (tx: MoneyTransaction) => (mentions(tx) ? 2 : 0) + (close(tx.amount, total) ? 1 : 0);
    // money in from them, or money out to them; from a statement, not added by hand
    return transactions
      .filter(tx => tx.documentId !== null && (toThem ? tx.amount > 0 : tx.amount < 0) && (takenBy.get(tx.id) ?? friend.id) === friend.id)
      .map(tx => ({ tx, score: score(tx) }))
      .sort((a, b) => b.score - a.score || b.tx.date.localeCompare(a.tx.date))
      .slice(0, MAX_TRANSFERS);
  }, [transactions, takenBy, friend, total, toThem]);
  const [picked, setPaidWith] = useState<number | null>(() => (transfers[0]?.score ? transfers[0].tx.id : null));
  // unticking can flip the direction: a pick that's no longer listed is dropped
  const paidWith = transfers.some(({ tx }) => tx.id === picked) ? picked : null;
  const [busy, setBusy] = useState(false);

  const sent = paidWith === null ? null : Math.abs(byId.get(paidWith)!.amount);

  async function submit() {
    if (busy || !ticked.size) return;
    setBusy(true);
    await onSettle([...ticked], paidWith);
    setBusy(false);
  }

  const toggle = (id: number) =>
    setTicked(t => {
      const next = new Set(t);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Modal
      title={toThem ? `you paid ${friend.name} back` : `${friend.name} paid you back`}
      onSubmit={submit}
      onCancel={onCancel}
      actions={
        <>
          <button type="button" className="btn" onClick={onCancel}>
            cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || !ticked.size}>
            {busy ? "settling…" : `settle ${formatMoney(Math.abs(total))}`}
          </button>
        </>
      }
    >
      <div className="mn-form">
        <Field label="with">
          <select value={paidWith ?? ""} onChange={e => setPaidWith(e.target.value === "" ? null : +e.target.value)}>
            <option value="">no transfer (cash, or it's not in a statement)</option>
            {transfers.map(({ tx }) => (
              <option key={tx.id} value={tx.id}>
                {dayText(tx.date, true)} · {tx.description} · {formatMoney(Math.abs(tx.amount))}
                {takenBy.has(tx.id) ? " (already linked)" : ""}
              </option>
            ))}
          </select>
        </Field>

        <div className="field">
          <span>for</span>
          <ul className="mn-pick mn-settle">
            {open.map(s => {
              const tx = byId.get(s.transactionId);
              return (
                <li key={s.id}>
                  <label className="check">
                    <input type="checkbox" checked={ticked.has(s.id)} onChange={() => toggle(s.id)} />
                    <span className="mn-settle-what">
                      {tx?.description}
                      <span className="note">{tx && dayText(tx.date, true)}</span>
                    </span>
                  </label>
                  <span className="mn-share-amt">{s.amount < 0 ? `you owe ${formatMoney(-s.amount)}` : formatMoney(s.amount)}</span>
                </li>
              );
            })}
          </ul>
        </div>

        {sent !== null &&
          sent !== Math.abs(total) &&
          (close(sent, total) ? (
            <p className="note">
              close enough: {formatMoney(sent)} sent for {formatMoney(Math.abs(total))}, so it settles all of it.
            </p>
          ) : (
            <p className="note">
              the transfer is {formatMoney(sent)}, but what&rsquo;s ticked comes to {formatMoney(Math.abs(total))}.
            </p>
          ))}
      </div>
    </Modal>
  );
}
