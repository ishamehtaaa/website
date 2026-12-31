"use client";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { Modal } from "@/components/modal";
import { dayText } from "@/lib/dates";
import { flip } from "@/lib/lists";
import { amountText, formatMoney, parseAmount } from "@/features/money/lib/statements";
import { plural } from "@/lib/text";
import type { MoneyFriend, MoneySplit, MoneyTransaction, ShareInput } from "@/lib/types";
import { okToLeave, useUnsaved } from "@/lib/unsaved";
import { StatementRecord } from "./statement-record";

// even: split equally between me and them. theirs: they owe all of it,
// equally between them. custom: type each share.
type Mode = "even" | "theirs" | "custom";

// Equal shares in cents. With me in it, the odd cents are mine; without, they
// go one each to the first friends so the shares add up exactly.
export function evenShares(amount: number, ids: number[], withMe: boolean): Map<number, number> {
  const n = ids.length + (withMe ? 1 : 0);
  const base = Math.trunc(amount / n);
  let extra = withMe ? 0 : amount - base * n;
  return new Map(
    ids.map(id => {
      const step = Math.sign(extra);
      extra -= step;
      return [id, base + step];
    }),
  );
}

const sameShares = (a: Map<number, number>, b: MoneySplit[]) => b.every(s => a.get(s.friendId) === s.amount);
const toText = (cents: number) => (cents / 100).toFixed(2);

// Who I split one transaction with, and what each of them owes me for it.
export function ShareDialog({
  tx,
  friends,
  shares,
  onAddFriend,
  onSave,
  onHide,
  onEdit,
  paidBack,
  onCancel,
}: {
  tx: MoneyTransaction;
  friends: MoneyFriend[];
  shares: MoneySplit[];
  onAddFriend: (name: string) => Promise<MoneyFriend | null>;
  onSave: (shares: ShareInput[]) => Promise<void>;
  // hide it from my list and totals, or bring it back
  onHide: (hidden: boolean) => void;
  // change it, when it was added by hand
  onEdit?: () => void;
  // when this is a transfer that settled up with a friend (linked at settle
  // up): theirs to me, or mine to them (toThem)
  paidBack?: { name: string; count: number; total: number; toThem: boolean; onUnlink: () => void };
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState(() => shares.map(s => s.friendId));
  const [mode, setMode] = useState<Mode>(() => {
    const ids = shares.map(s => s.friendId);
    if (!ids.length || sameShares(evenShares(tx.amount, ids, true), shares)) return "even";
    return sameShares(evenShares(tx.amount, ids, false), shares) ? "theirs" : "custom";
  });
  const [openedAs] = useState(mode);
  useUnsaved(picked.length > 0 && mode !== openedAs);
  const [custom, setCustom] = useState<Record<number, string>>(() =>
    Object.fromEntries(shares.map(s => [s.friendId, toText(s.amount)])),
  );
  const [error, setError] = useState("");

  const computed: Map<number, number | null> =
    mode === "custom"
      ? new Map(picked.map(id => [id, parseAmount(custom[id] ?? "")]))
      : picked.length
        ? evenShares(tx.amount, picked, mode === "even")
        : new Map();
  const theirs = [...computed.values()].reduce<number>((n, v) => n + (v ?? 0), 0);

  function toggle(id: number) {
    setError("");
    setPicked(p => flip(p, id));
  }

  function switchMode(next: Mode) {
    // custom starts from whatever the shares were just now
    if (next === "custom") setCustom(Object.fromEntries([...computed].map(([id, c]) => [id, c === null ? "" : toText(c)])));
    setMode(next);
  }

  function save() {
    const out: ShareInput[] = [];
    for (const id of picked) {
      const amount = computed.get(id);
      if (!amount) return setError(`give ${friends.find(f => f.id === id)?.name ?? "them"} a share, or untick them`);
      out.push({ friendId: id, amount });
    }
    return onSave(out);
  }

  return (
    <Modal
      title={tx.description}
      okLabel="save"
      look="primary plank"
      onSubmit={save}
      onCancel={onCancel}
      start={
        <>
          {onEdit && (
            <button type="button" className="btn" onClick={() => okToLeave() && onEdit()}>
              change
            </button>
          )}
          <button type="button" className="btn" onClick={() => okToLeave() && onHide(!tx.hidden)}>
            {tx.hidden ? "unhide" : "hide"}
          </button>
          {shares.length > 0 && (
            <ConfirmButton label="not shared" ask="remove the split?" onConfirm={() => onSave([])} />
          )}
        </>
      }
    >
      <div className="mn-form">
        <p className="note">
          {dayText(tx.date)} · <b>{amountText(tx.amount)}</b>
        </p>
        {paidBack && (
          <p className="note">
            {paidBack.toThem ? `you paid ${paidBack.name} back with this` : `${paidBack.name} paid you back with this`}, for{" "}
            {plural(paidBack.count, "thing")} (
            {formatMoney(paidBack.total)}).{" "}
            <button type="button" className="textlink" onClick={paidBack.onUnlink}>
              unlink
            </button>
          </p>
        )}

        {friends.length > 0 && (
          <ul className="mn-pick">
            {friends.map(f => {
              const on = picked.includes(f.id);
              const share = computed.get(f.id);
              return (
                <li key={f.id}>
                  <label className="check">
                    <input type="checkbox" checked={on} onChange={() => toggle(f.id)} />
                    {f.name}
                  </label>
                  {on &&
                    (mode === "custom" ? (
                      <input
                        className="input mn-share-amt"
                        inputMode="decimal"
                        aria-label={`${f.name}'s share`}
                        placeholder="0.00"
                        value={custom[f.id] ?? ""}
                        onChange={e => setCustom(c => ({ ...c, [f.id]: e.target.value }))}
                      />
                    ) : (
                      <span className="mn-share-amt">{share ? formatMoney(share) : ""}</span>
                    ))}
                </li>
              );
            })}
          </ul>
        )}

        <NewFriend first={!friends.length} onAddFriend={onAddFriend} onAdded={f => setPicked(p => [...p, f.id])} />

        {picked.length > 0 && (
          <>
            <div className="switch" role="group" aria-label="how">
              {(
                [
                  ["even", "split with me"],
                  ["theirs", picked.length > 1 ? "theirs, split" : "all theirs"],
                  ["custom", "custom"],
                ] as const
              ).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={mode === k} onClick={() => switchMode(k)}>
                  {label}
                </button>
              ))}
            </div>
            <p className="note">
              they owe {formatMoney(theirs)} · your share {formatMoney(tx.amount - theirs)}
            </p>
          </>
        )}
        {error && <p className="err">{error}</p>}
        <StatementRecord fields={tx.source} />
      </div>
    </Modal>
  );
}

// Someone I haven't split with before.
export function NewFriend({
  first,
  onAddFriend,
  onAdded,
}: {
  first: boolean;
  onAddFriend: (name: string) => Promise<MoneyFriend | null>;
  onAdded: (friend: MoneyFriend) => void;
}) {
  const [name, setName] = useState("");

  async function add() {
    if (!name.trim()) return;
    const friend = await onAddFriend(name.trim());
    if (!friend) return;
    setName("");
    onAdded(friend);
  }

  return (
    <div className="mn-newfriend">
      <input
        className="input"
        placeholder={first ? "who did you split it with?" : "someone new"}
        value={name}
        onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          // Enter here adds the friend; it doesn't save the dialog
          if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            add();
          }
        }}
      />
      <button type="button" className="btn" onClick={add} disabled={!name.trim()}>
        add
      </button>
    </div>
  );
}
