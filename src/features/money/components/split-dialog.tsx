"use client";
import { useState } from "react";
import { Modal } from "@/components/modal";
import { formatMoney } from "@/features/money/lib/statements";
import { plural } from "@/lib/text";
import type { MoneyFriend, MoneyTransaction, ShareInput } from "@/lib/types";
import { evenShares, NewFriend } from "./share-dialog";

// Several transactions, all split the same way with the same people.
export function SplitDialog({
  txs,
  friends,
  onAddFriend,
  onSave,
  onCancel,
}: {
  txs: MoneyTransaction[];
  friends: MoneyFriend[];
  onAddFriend: (name: string) => Promise<MoneyFriend | null>;
  onSave: (splits: { id: number; shares: ShareInput[] }[]) => Promise<void>;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const [withMe, setWithMe] = useState(true);
  const [error, setError] = useState("");

  const splits = txs.map(tx => ({
    id: tx.id,
    shares: picked.length ? [...evenShares(tx.amount, picked, withMe)].map(([friendId, amount]) => ({ friendId, amount })) : [],
  }));
  const theirs = splits.reduce((n, s) => n + s.shares.reduce((m, x) => m + x.amount, 0), 0);
  const total = txs.reduce((n, tx) => n + tx.amount, 0);

  return (
    <Modal
      title={`split ${plural(txs.length, "thing")}`}
      okLabel="split"
      look="primary plank"
      onCancel={onCancel}
      onSubmit={() => {
        if (!picked.length) return setError("pick who you split them with");
        return onSave(splits);
      }}
    >
      <div className="mn-form">
        <p className="note">
          <b>{formatMoney(total)}</b> in all
        </p>
        {friends.length > 0 && (
          <ul className="mn-pick">
            {friends.map(f => (
              <li key={f.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={picked.includes(f.id)}
                    onChange={() => {
                      setError("");
                      setPicked(p => (p.includes(f.id) ? p.filter(x => x !== f.id) : [...p, f.id]));
                    }}
                  />
                  {f.name}
                </label>
              </li>
            ))}
          </ul>
        )}
        <NewFriend first={!friends.length} onAddFriend={onAddFriend} onAdded={f => setPicked(p => [...p, f.id])} />
        <div className="switch" role="group" aria-label="how">
          <button type="button" aria-pressed={withMe} onClick={() => setWithMe(true)}>
            split with me
          </button>
          <button type="button" aria-pressed={!withMe} onClick={() => setWithMe(false)}>
            {picked.length > 1 ? "theirs, split" : "all theirs"}
          </button>
        </div>
        {picked.length > 0 && (
          <p className="note">
            they owe {formatMoney(theirs)} · your share {formatMoney(total - theirs)}
          </p>
        )}
        {error && <p className="err">{error}</p>}
      </div>
    </Modal>
  );
}
