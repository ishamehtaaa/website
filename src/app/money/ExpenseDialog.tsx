"use client";
import { useState } from "react";
import { Field, Modal } from "@/components/Modal";
import { parseAmount } from "@/lib/statements";
import type { ExpenseInput, MoneyFriend, MoneySplit, MoneyTransaction } from "@/lib/types";

const NEW = "new";
const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, here

// An expense that isn't in a statement: cash, or my share of something a
// friend paid (Splitwise and the like), which I then owe them.
export function ExpenseDialog({
  expense,
  debt,
  friends,
  onAddFriend,
  onSave,
  onDelete,
  onCancel,
}: {
  // the one being changed; none = a new one
  expense?: MoneyTransaction;
  // what I owe for it, when a friend paid
  debt?: MoneySplit;
  friends: MoneyFriend[];
  onAddFriend: (name: string) => Promise<MoneyFriend | null>;
  onSave: (e: ExpenseInput) => Promise<void>;
  onDelete?: () => void;
  onCancel: () => void;
}) {
  const [date, setDate] = useState(expense?.date ?? today());
  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(expense ? (expense.amount / 100).toFixed(2) : "");
  const [paidBy, setPaidBy] = useState(expense?.paidBy == null ? "" : String(expense.paidBy));
  const [newName, setNewName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const cents = parseAmount(amount);
  const theyPaid = paidBy !== "";
  const reopens =
    debt?.settledAt && (paidBy !== String(expense?.paidBy ?? "") || cents !== expense?.amount);

  async function save() {
    if (busy) return;
    if (!description.trim()) return setError("what was it?");
    if (!cents || cents <= 0) return setError("how much? (more than $0)");
    let friendId: number | null = null;
    if (paidBy === NEW) {
      if (!newName.trim()) return setError("who paid?");
      setBusy(true);
      const friend = await onAddFriend(newName.trim());
      setBusy(false);
      if (!friend) return;
      setPaidBy(String(friend.id));
      friendId = friend.id;
    } else if (paidBy) friendId = +paidBy;
    setBusy(true);
    await onSave({ date, description: description.trim(), amount: cents, paidBy: friendId });
    setBusy(false);
  }

  return (
    <Modal
      title={expense ? "change expense" : "add an expense"}
      onSubmit={save}
      onCancel={onCancel}
      actions={
        <>
          {onDelete && (
            <span className="mn-dialog-start">
              <button type="button" className="btn" onClick={onDelete}>
                remove
              </button>
            </span>
          )}
          <button type="button" className="btn" onClick={onCancel}>
            cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "saving…" : expense ? "save" : "add"}
          </button>
        </>
      }
    >
      <div className="mn-upload">
        <Field label="what">
          <input value={description} onChange={e => setDescription(e.target.value)} maxLength={300} placeholder="dinner at Ten Foot Henry" />
        </Field>
        <Field label="who paid">
          <select value={paidBy} onChange={e => setPaidBy(e.target.value)}>
            <option value="">me</option>
            {friends.map(f => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
            <option value={NEW}>someone new…</option>
          </select>
        </Field>
        {paidBy === NEW && (
          <Field label="their name">
            <input value={newName} onChange={e => setNewName(e.target.value)} maxLength={60} />
          </Field>
        )}
        <Field label={theyPaid ? "your share (what you owe them)" : "amount"}>
          <input inputMode="decimal" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value)} />
        </Field>
        <Field label="when">
          <input type="date" value={date} onChange={e => setDate(e.target.value)} required />
        </Field>
        {theyPaid && <p className="note">Only your share counts as your spending.</p>}
        {reopens && <p className="note">This is settled; changing who paid or how much opens it again.</p>}
        {error && <p className="mn-error">{error}</p>}
      </div>
    </Modal>
  );
}
