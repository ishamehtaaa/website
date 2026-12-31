"use client";
import { useCallback, useMemo, useState } from "react";
import { attempt, flash } from "@/components/flash";
import { Field, Modal, useDialogs } from "@/components/modal";
import { askAboutLink } from "@/components/share-link";
import { TopBar } from "@/components/top-bar";
import { api } from "@/lib/api";
import { formatMoney } from "@/features/money/lib/statements";
import { plural } from "@/lib/text";
import type { ExpenseInput, MoneyFriend, MoneySplit, MoneyState, MoneyTransaction, ShareInput, StatementRow } from "@/lib/types";
import { booksOf } from "@/features/money/lib/books";
import { DescribeDialog } from "./describe-dialog";
import { ExpenseDialog } from "./expense-dialog";
import { SettleDialog } from "./settle-dialog";
import { ShareDialog } from "./share-dialog";
import { SplitDialog } from "./split-dialog";
import { StatementsDialog } from "./statements-dialog";
import { Transactions } from "./transactions";
import { UploadDialog } from "./upload-dialog";

// the dialog that's open, and what it's about
type Open =
  | { kind: "upload" }
  | { kind: "docs" }
  | { kind: "describe"; id: number }
  | { kind: "settle"; id: number }
  | { kind: "share"; id: number }
  // several at once
  | { kind: "split"; txs: MoneyTransaction[] }
  // an expense added by hand: a new one (id null), or changing one
  | { kind: "expense"; id: number | null }
  | null;

export function Money({ initial }: { initial: MoneyState }) {
  const [state, setState] = useState(initial);
  const [open, setOpen] = useState<Open>(null);
  const [friendId, setFriendId] = useState<number | null>(null);
  const { dialog, ask, confirm } = useDialogs();

  const { transactions, friends, documents, splits } = state;
  const books = useMemo(() => booksOf(state), [state]);
  const { owed, sharesOf, inDocument, settledBy, nameOf } = books;
  const close = () => setOpen(null);

  // ---- changes ----

  const imported = (name: string, rows: StatementRow[]) =>
    attempt("couldn't import that", async () => {
      const res = await api<{ added: number; skipped: number; filled: number; state: MoneyState }>("/api/money/documents", {
        body: { name, rows },
      });
      setState(res.state);
      setOpen(null);
      const filled = res.filled ? `, filled in ${plural(res.filled, "statement record")}` : "";
      flash(
        res.added
          ? `added ${plural(res.added, "transaction")}${res.skipped ? ` (${res.skipped} already here)` : ""}${filled}`
          : `everything in that file is already here${filled}`,
      );
    });

  const addFriend = async (name: string) =>
    (await attempt("couldn't add them", async () => {
      const friend = await api<MoneyFriend>("/api/money/friends", { body: { name } });
      setState(s => ({
        ...s,
        friends: [...s.friends, friend].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())),
      }));
      return friend;
    })) ?? null;

  const saveShares = (id: number, shares: ShareInput[]) =>
    attempt("couldn't save that", async () => {
      const fresh = await api<MoneySplit[]>(`/api/money/transactions/${id}/shares`, { method: "PUT", body: { shares } });
      setState(s => ({ ...s, splits: [...s.splits.filter(x => x.transactionId !== id), ...fresh] }));
      setOpen(null);
    });

  const saveSplits = (list: { id: number; shares: ShareInput[] }[]) =>
    attempt("couldn't split those", async () => {
      const fresh = await api<MoneySplit[]>("/api/money/shares", { method: "PUT", body: { transactions: list } });
      const ids = new Set(list.map(x => x.id));
      setState(s => ({ ...s, splits: [...s.splits.filter(x => !ids.has(x.transactionId)), ...fresh] }));
      setOpen(null);
      flash(`split ${plural(list.length, "thing")}`);
    });

  const setHidden = (tx: MoneyTransaction, hidden: boolean) =>
    attempt("couldn't change that", async () => {
      const fresh = await api<MoneyTransaction>(`/api/money/transactions/${tx.id}/hidden`, { method: "PUT", body: { hidden } });
      setState(s => ({ ...s, transactions: s.transactions.map(x => (x.id === tx.id ? fresh : x)) }));
      setOpen(null);
      flash(hidden ? "hidden: it's under the hidden tab now" : "it's back");
    });

  // every split, fresh from a settle up or an unlink
  const setSplits = (all: MoneySplit[]) => {
    setState(s => ({ ...s, splits: all }));
    setOpen(null);
  };

  const setToken = (id: number, shareToken: string | null) =>
    setState(s => ({ ...s, friends: s.friends.map(f => (f.id === id ? { ...f, shareToken } : f)) }));

  // A friend's read-only report: what they owe and for what, always current.
  // Showing the link again doesn't change it.
  async function showReport(f: MoneyFriend, token = f.shareToken) {
    if (!token && !f.shareToken) {
      const made = await confirm(`make a link to ${f.name}'s report? anyone with it can see what they owe you and for what.`, "make a link");
      if (!made) return;
    }
    token ??=
      (await attempt("couldn't make a link", async () => {
        const made = (await api<{ shareToken: string }>(`/api/money/friends/${f.id}/report`, { method: "POST" })).shareToken;
        setToken(f.id, made);
        return made;
      })) ?? null;
    if (!token) return;
    const choice = await askAboutLink(ask, {
      title: `${f.name}'s report`,
      label: `send this to ${f.name}: what they owe you and for what (and what they've paid back)`,
      path: `/owed/${token}`,
    });
    if (choice === "new") return showReport(f, null);
    if (choice === "stop") {
      await attempt("couldn't change the link", async () => {
        await api(`/api/money/friends/${f.id}/report`, { method: "DELETE" });
        setToken(f.id, null);
        flash("that link is off");
      });
    }
  }

  const settle = (f: MoneyFriend, splitIds: number[], paidWith: number | null) =>
    attempt("couldn't settle up", async () => {
      setSplits(await api<MoneySplit[]>(`/api/money/friends/${f.id}/settle`, { body: { splitIds, paidWith } }));
      flash(owed.get(f.id)?.count === splitIds.length ? `all square with ${f.name}` : `settled ${plural(splitIds.length, "thing")} with ${f.name}`);
    });

  const unlink = (tx: MoneyTransaction) =>
    attempt("couldn't unlink it", async () => {
      setSplits(await api<MoneySplit[]>(`/api/money/transactions/${tx.id}/payment`, { method: "DELETE" }));
      flash("unlinked: those are open again");
    });

  async function renameFriend(f: MoneyFriend) {
    const name = await ask<string>(done => (
      <Modal title={`rename ${f.name}`} okLabel="save" look="primary plank" onSubmit={d => done(String(d.get("name")).trim())} onCancel={() => done(null)}>
        <Field label="name">
          <input name="name" defaultValue={f.name} maxLength={60} required />
        </Field>
      </Modal>
    ));
    if (!name || name === f.name) return;
    await attempt("couldn't rename them", async () => setState(await api<MoneyState>(`/api/money/friends/${f.id}`, { method: "PATCH", body: { name } })));
  }

  async function removeFriend(f: MoneyFriend) {
    const o = owed.get(f.id);
    const warn = !o?.cents ? "" : o.cents > 0 ? ` they still owe you ${formatMoney(o.cents)}.` : ` you still owe them ${formatMoney(-o.cents)}.`;
    if (!(await confirm(`remove ${f.name} and everything split with them?${warn}`))) return;
    await attempt("couldn't remove them", async () => {
      setState(await api<MoneyState>(`/api/money/friends/${f.id}`, { method: "DELETE" }));
      setFriendId(null);
    });
  }

  async function removeDocument(id: number, name: string) {
    const txs = inDocument.get(id) ?? [];
    const shared = txs.filter(tx => sharesOf.has(tx.id)).length;
    const warn = shared ? ` ${shared} of them ${shared === 1 ? "is" : "are"} split with friends.` : "";
    if (!(await confirm(`remove “${name}” and its ${plural(txs.length, "transaction")}?${warn}`))) return;
    await attempt("couldn't remove that", async () => setState(await api<MoneyState>(`/api/money/documents/${id}`, { method: "DELETE" })));
  }

  const redescribe = (id: number, columns: string[]) =>
    attempt("couldn't change them", async () => {
      setState(await api<MoneyState>(`/api/money/documents/${id}/descriptions`, { method: "PUT", body: { columns } }));
      setOpen({ kind: "docs" });
      flash("descriptions changed");
    });

  const saveExpense = (id: number | null, e: ExpenseInput) =>
    attempt("couldn't save that", async () => {
      setState(await api<MoneyState>(id === null ? "/api/money/transactions" : `/api/money/transactions/${id}`, { method: id === null ? "POST" : "PUT", body: e }));
      setOpen(null);
    });

  async function removeExpense(tx: MoneyTransaction) {
    if (!(await confirm(`remove “${tx.description}”${sharesOf.has(tx.id) ? " and what's split on it" : ""}?`))) return;
    await attempt("couldn't remove that", async () => {
      setState(await api<MoneyState>(`/api/money/transactions/${tx.id}`, { method: "DELETE" }));
      setOpen(null);
    });
  }

  // a friend-paid expense opens as itself: there's nothing more to split
  const openTransaction = useCallback(
    (tx: MoneyTransaction) => setOpen({ kind: tx.paidBy !== null ? "expense" : "share", id: tx.id }),
    [],
  );

  const openSplit = useCallback((txs: MoneyTransaction[]) => setOpen({ kind: "split", txs }), []);

  const picked = friendId === null ? null : (friends.find(f => f.id === friendId) ?? null);
  const pickedOwes = picked && owed.get(picked.id);
  const describing = open?.kind === "describe" ? documents.find(d => d.id === open.id) : undefined;
  const settling = open?.kind === "settle" ? friends.find(f => f.id === open.id) : undefined;
  const sharing = open?.kind === "share" ? transactions.find(tx => tx.id === open.id) : undefined;
  const expense = open?.kind === "expense" ? transactions.find(tx => tx.id === open.id) : undefined;
  // what the open transaction paid for, when it's a transfer I settled up with
  const paid = sharing ? splits.filter(s => s.paidWith === sharing.id) : [];

  async function askToUnlink(tx: MoneyTransaction) {
    const things = paid.length === 1 ? "thing" : "things";
    if (await confirm(`unlink this transfer? the ${things} it settled will be open again.`, "unlink")) await unlink(tx);
  }

  return (
    <>
      <TopBar title="money" friends={false}>
        {documents.length > 0 && (
          <button type="button" className="btn" onClick={() => setOpen({ kind: "docs" })}>
            statements
          </button>
        )}
        <button type="button" className="btn" onClick={() => setOpen({ kind: "expense", id: null })}>
          + expense
        </button>
        <button type="button" className="btn primary towel" onClick={() => setOpen({ kind: "upload" })}>
          + statement
        </button>
      </TopBar>

      {!transactions.length ? (
        <p className="note">add a statement (CSV) or an expense to start</p>
      ) : (
        <>
          <section className="mn-friends" aria-label="friends">
            {friends.map(f => {
              const o = owed.get(f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  className="tile mn-friend"
                  aria-pressed={friendId === f.id}
                  onClick={() => setFriendId(id => (id === f.id ? null : f.id))}
                >
                  <b>{f.name}</b>
                  <span className={o && o.cents > 0 ? "owes" : ""}>
                    {!o || !o.cents ? "all square" : o.cents > 0 ? `owes ${formatMoney(o.cents)}` : `you owe ${formatMoney(-o.cents)}`}
                  </span>
                </button>
              );
            })}
            {!friends.length && <p className="note">no friends yet: add them when you split something.</p>}
          </section>

          {picked && (
            <div className="mn-friendbar">
              <span>
                {!pickedOwes
                  ? `${picked.name} is all square`
                  : pickedOwes.cents < 0
                    ? `you owe ${picked.name} ${formatMoney(-pickedOwes.cents)} (${plural(pickedOwes.count, "thing")} open)`
                    : `${picked.name} owes you ${formatMoney(pickedOwes.cents)} (${plural(pickedOwes.count, "thing")} open)`}
              </span>
              <span className="mn-friendbar-end">
                {pickedOwes && (
                  <button type="button" className="btn good" onClick={() => setOpen({ kind: "settle", id: picked.id })}>
                    settle up
                  </button>
                )}
                <button type="button" className="btn" onClick={() => showReport(picked)}>
                  share report
                </button>
                <button type="button" className="btn" onClick={() => renameFriend(picked)}>
                  rename
                </button>
                <button type="button" className="btn" onClick={() => removeFriend(picked)}>
                  remove
                </button>
              </span>
            </div>
          )}

          <Transactions books={books} friendId={friendId} onOpen={openTransaction} onSplit={openSplit} />
        </>
      )}

      {open?.kind === "docs" && (
        <StatementsDialog
          documents={documents}
          books={books}
          onColumns={d => setOpen({ kind: "describe", id: d.id })}
          onRemove={d => removeDocument(d.id, d.name)}
          onClose={close}
        />
      )}
      {settling && (
        <SettleDialog
          friend={settling}
          open={splits.filter(s => s.friendId === settling.id && !s.settledAt)}
          transactions={transactions}
          takenBy={settledBy}
          onSettle={(ids, paidWith) => settle(settling, ids, paidWith)}
          onCancel={close}
        />
      )}
      {describing && (
        <DescribeDialog
          name={describing.name}
          transactions={inDocument.get(describing.id) ?? []}
          onSave={columns => redescribe(describing.id, columns)}
          onCancel={() => setOpen({ kind: "docs" })}
        />
      )}
      {open?.kind === "upload" && <UploadDialog onImport={imported} onCancel={close} />}
      {open?.kind === "split" && (
        <SplitDialog txs={open.txs} friends={friends} onAddFriend={addFriend} onSave={saveSplits} onCancel={close} />
      )}
      {sharing && (
        <ShareDialog
          tx={sharing}
          friends={friends}
          shares={sharesOf.get(sharing.id) ?? []}
          onAddFriend={addFriend}
          onSave={shares => saveShares(sharing.id, shares)}
          onHide={hidden => setHidden(sharing, hidden)}
          onEdit={sharing.documentId === null ? () => setOpen({ kind: "expense", id: sharing.id }) : undefined}
          paidBack={
            paid.length
              ? {
                  name: nameOf.get(paid[0].friendId) ?? "",
                  count: paid.length,
                  total: Math.abs(paid.reduce((n, s) => n + s.amount, 0)),
                  toThem: sharing.amount > 0,
                  onUnlink: () => askToUnlink(sharing),
                }
              : undefined
          }
          onCancel={close}
        />
      )}
      {open?.kind === "expense" && (open.id === null || expense) && (
        <ExpenseDialog
          key={open.id ?? "new"}
          expense={expense}
          debt={expense && splits.find(s => s.transactionId === expense.id && s.friendId === expense.paidBy)}
          friends={friends}
          onAddFriend={addFriend}
          onSave={e => saveExpense(open.id, e)}
          onDelete={expense && (() => removeExpense(expense))}
          onCancel={close}
        />
      )}
      {dialog}
    </>
  );
}
