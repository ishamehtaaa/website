"use client";
import { useMemo, useState } from "react";
import { Field, Modal } from "@/components/Modal";
import { formatMoney } from "@/lib/statements";
import type { MoneyFriend, MoneySplit, MoneyTransaction } from "@/lib/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (d: string) => `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}`;
const MAX_TRANSFERS = 40;

// They paid me back: for which things (all ticked to start), and with which
// transfer in my statements, if it's there. Transfers that look like theirs
// (their name in it, or the right amount) come first.
export function SettleDialog({
  friend,
  open,
  transactions,
  takenBy,
  onSettle,
  onCancel,
}: {
  friend: MoneyFriend;
  // their unsettled shares
  open: MoneySplit[];
  transactions: MoneyTransaction[];
  // transfer id -> the friend it already paid back for
  takenBy: Map<number, number>;
  onSettle: (splitIds: number[], paidWith: number | null) => Promise<void>;
  onCancel: () => void;
}) {
  const byId = useMemo(() => new Map(transactions.map(tx => [tx.id, tx])), [transactions]);
  const [ticked, setTicked] = useState(() => new Set(open.map(s => s.id)));
  const total = open.filter(s => ticked.has(s.id)).reduce((n, s) => n + s.amount, 0);
  const owed = open.reduce((n, s) => n + s.amount, 0);

  const transfers = useMemo(() => {
    const name = new RegExp(`\\b${friend.name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    const mentions = (tx: MoneyTransaction) => [tx.description, ...(tx.source ?? []).map(([, v]) => v)].some(v => name.test(v));
    const score = (tx: MoneyTransaction) => (mentions(tx) ? 2 : 0) + (-tx.amount === owed ? 1 : 0);
    return transactions
      .filter(tx => tx.amount < 0 && (takenBy.get(tx.id) ?? friend.id) === friend.id)
      .map(tx => ({ tx, score: score(tx) }))
      .sort((a, b) => b.score - a.score || b.tx.date.localeCompare(a.tx.date))
      .slice(0, MAX_TRANSFERS);
  }, [transactions, takenBy, friend, owed]);
  const [paidWith, setPaidWith] = useState<number | null>(() => (transfers[0]?.score ? transfers[0].tx.id : null));
  const [busy, setBusy] = useState(false);

  const sent = paidWith === null ? null : -byId.get(paidWith)!.amount;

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
      title={`${friend.name} paid you back`}
      onSubmit={submit}
      onCancel={onCancel}
      actions={
        <>
          <button type="button" className="btn" onClick={onCancel}>
            cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || !ticked.size}>
            {busy ? "settling…" : `settle ${formatMoney(total)}`}
          </button>
        </>
      }
    >
      <div className="mn-upload">
        <Field label="with">
          <select value={paidWith ?? ""} onChange={e => setPaidWith(e.target.value === "" ? null : +e.target.value)}>
            <option value="">no transfer (cash, or it's not in a statement)</option>
            {transfers.map(({ tx }) => (
              <option key={tx.id} value={tx.id}>
                {day(tx.date)} · {tx.description} · {formatMoney(-tx.amount)}
                {takenBy.has(tx.id) ? " (already linked)" : ""}
              </option>
            ))}
          </select>
        </Field>

        <div className="field">
          <span>for</span>
          <ul className="mn-settle">
            {open.map(s => {
              const tx = byId.get(s.transactionId);
              return (
                <li key={s.id}>
                  <label className="check">
                    <input type="checkbox" checked={ticked.has(s.id)} onChange={() => toggle(s.id)} />
                    <span className="mn-settle-what">
                      {tx?.description}
                      <span className="note">{tx && day(tx.date)}</span>
                    </span>
                  </label>
                  <span className="mn-share-amt">{formatMoney(s.amount)}</span>
                </li>
              );
            })}
          </ul>
        </div>

        {sent !== null && sent !== total && (
          <p className="note">
            The transfer is {formatMoney(sent)}; what&rsquo;s ticked comes to {formatMoney(total)}.
          </p>
        )}
      </div>
    </Modal>
  );
}
