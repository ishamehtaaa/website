"use client";
import { useMemo, useState } from "react";
import { flash } from "@/components/Flash";
import { useDialogs } from "@/components/Modal";
import { TopBar } from "@/components/TopBar";
import { api, errorMessage } from "@/lib/api";
import { amountText, formatMoney } from "@/lib/statements";
import type { MoneyFriend, MoneySplit, MoneyState, MoneyTransaction, ShareInput, StatementRow } from "@/lib/types";
import { ShareDialog } from "./ShareDialog";
import { UploadDialog } from "./UploadDialog";

type Show = "all" | "shared" | "unshared";
type Open = { kind: "upload" } | { kind: "share"; id: number } | null;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (ym: string) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const dayLabel = (date: string) => `${MONTHS[+date.slice(5, 7) - 1].slice(0, 3)} ${+date.slice(8, 10)}`;

const PAGE = 300;

export function Money({ initial }: { initial: MoneyState }) {
  const [state, setState] = useState(initial);
  const [open, setOpen] = useState<Open>(null);
  const [show, setShow] = useState<Show>("all");
  const [friendId, setFriendId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const { dialog, confirm } = useDialogs();

  const { transactions, friends, documents, splits } = state;

  const sharesOf = useMemo(() => {
    const m = new Map<number, MoneySplit[]>();
    for (const s of splits) m.set(s.transactionId, [...(m.get(s.transactionId) ?? []), s]);
    return m;
  }, [splits]);
  const nameOf = useMemo(() => new Map(friends.map(f => [f.id, f.name])), [friends]);

  // what each friend still owes, and for how many things
  const owed = useMemo(() => {
    const m = new Map<number, { cents: number; count: number }>();
    for (const s of splits) {
      if (s.settledAt) continue;
      const o = m.get(s.friendId) ?? { cents: 0, count: 0 };
      m.set(s.friendId, { cents: o.cents + s.amount, count: o.count + 1 });
    }
    return m;
  }, [splits]);

  const q = query.trim().toLowerCase();
  const list = transactions.filter(tx => {
    const shares = sharesOf.get(tx.id);
    if (show === "shared" && !shares) return false;
    if (show === "unshared" && shares) return false;
    if (friendId !== null && !shares?.some(s => s.friendId === friendId)) return false;
    return !q || tx.description.toLowerCase().includes(q);
  });

  // newest month first, as the server sorts them
  const months: { ym: string; txs: MoneyTransaction[] }[] = [];
  for (const tx of list.slice(0, limit)) {
    const ym = tx.date.slice(0, 7);
    if (months.at(-1)?.ym !== ym) months.push({ ym, txs: [] });
    months.at(-1)!.txs.push(tx);
  }
  // totals over the whole filtered month, not just the rows drawn so far
  const monthTotals = new Map<string, { spent: number; mine: number }>();
  for (const tx of list) {
    if (tx.amount <= 0) continue;
    const ym = tx.date.slice(0, 7);
    const theirs = (sharesOf.get(tx.id) ?? []).reduce((n, s) => n + s.amount, 0);
    const o = monthTotals.get(ym) ?? { spent: 0, mine: 0 };
    monthTotals.set(ym, { spent: o.spent + tx.amount, mine: o.mine + tx.amount - theirs });
  }

  const counts = {
    all: transactions.length,
    shared: transactions.filter(tx => sharesOf.has(tx.id)).length,
    unshared: transactions.filter(tx => !sharesOf.has(tx.id)).length,
  };

  // ---- changes ----

  async function imported(name: string, rows: StatementRow[]) {
    try {
      const res = await api<{ added: number; skipped: number; state: MoneyState }>("/api/money/documents", {
        body: { name, rows },
      });
      setState(res.state);
      setOpen(null);
      flash(
        res.added
          ? `added ${res.added} transaction${res.added === 1 ? "" : "s"}${res.skipped ? ` (${res.skipped} already here)` : ""}`
          : "everything in that file is already here",
      );
    } catch (err) {
      flash(errorMessage(err, "couldn't import that"));
    }
  }

  async function addFriend(name: string): Promise<MoneyFriend | null> {
    try {
      const friend = await api<MoneyFriend>("/api/money/friends", { body: { name } });
      setState(s => ({
        ...s,
        friends: [...s.friends, friend].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())),
      }));
      return friend;
    } catch (err) {
      flash(errorMessage(err, "couldn't add them"));
      return null;
    }
  }

  async function saveShares(id: number, shares: ShareInput[]) {
    try {
      const fresh = await api<MoneySplit[]>(`/api/money/transactions/${id}/shares`, { method: "PUT", body: { shares } });
      setState(s => ({ ...s, splits: [...s.splits.filter(x => x.transactionId !== id), ...fresh] }));
      setOpen(null);
    } catch (err) {
      flash(errorMessage(err, "couldn't save that"));
    }
  }

  async function settle(f: MoneyFriend) {
    const o = owed.get(f.id);
    if (!o || !(await confirm(`${f.name} paid you back ${formatMoney(o.cents)}?`, "settle up"))) return;
    try {
      const all = await api<MoneySplit[]>(`/api/money/friends/${f.id}/settle`, { method: "POST" });
      setState(s => ({ ...s, splits: all }));
      flash(`all square with ${f.name}`);
    } catch (err) {
      flash(errorMessage(err, "couldn't settle up"));
    }
  }

  async function removeFriend(f: MoneyFriend) {
    const o = owed.get(f.id);
    const warn = o ? ` They still owe you ${formatMoney(o.cents)}.` : "";
    if (!(await confirm(`Remove ${f.name} and everything split with them?${warn}`))) return;
    try {
      setState(await api<MoneyState>(`/api/money/friends/${f.id}`, { method: "DELETE" }));
      setFriendId(null);
    } catch (err) {
      flash(errorMessage(err, "couldn't remove them"));
    }
  }

  async function removeDocument(id: number, name: string) {
    const ids = new Set(transactions.filter(tx => tx.documentId === id).map(tx => tx.id));
    const shared = [...ids].filter(i => sharesOf.has(i)).length;
    const warn = shared ? ` ${shared} of them ${shared === 1 ? "is" : "are"} split with friends.` : "";
    if (!(await confirm(`Remove “${name}” and its ${ids.size} transactions?${warn}`))) return;
    try {
      setState(await api<MoneyState>(`/api/money/documents/${id}`, { method: "DELETE" }));
    } catch (err) {
      flash(errorMessage(err, "couldn't remove that"));
    }
  }

  const picked = friendId === null ? null : (friends.find(f => f.id === friendId) ?? null);
  const sharing = open?.kind === "share" ? transactions.find(tx => tx.id === open.id) : undefined;

  return (
    <>
      <TopBar title="money">
        <button type="button" className="btn primary" onClick={() => setOpen({ kind: "upload" })}>
          + statement
        </button>
      </TopBar>

      {!transactions.length ? (
        <div className="card mn-empty">
          <p>Add a bank or credit card statement to start: a CSV export, or an OFX/QFX file.</p>
          <p className="note">
            Then tap anything you split with someone to say who owes you what. It stays here, just for you.
          </p>
        </div>
      ) : (
        <>
          <section className="mn-friends" aria-label="friends">
            {friends.map(f => {
              const o = owed.get(f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`mn-friend${friendId === f.id ? " active" : ""}`}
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
            {!friends.length && <p className="note">No friends yet: add them when you split something.</p>}
          </section>

          {picked && (
            <div className="mn-friendbar">
              <span>
                {owed.get(picked.id)
                  ? `${picked.name} owes you ${formatMoney(owed.get(picked.id)!.cents)} for ${owed.get(picked.id)!.count} thing${owed.get(picked.id)!.count === 1 ? "" : "s"}`
                  : `${picked.name} is all square`}
              </span>
              <span className="mn-friendbar-end">
                {owed.get(picked.id) && (
                  <button type="button" className="btn good" onClick={() => settle(picked)}>
                    settle up
                  </button>
                )}
                <button type="button" className="btn" onClick={() => removeFriend(picked)}>
                  remove
                </button>
              </span>
            </div>
          )}

          <div className="mn-controls">
            <nav className="tabs" aria-label="show">
              {(["all", "shared", "unshared"] as const).map(k => (
                <button
                  key={k}
                  type="button"
                  className={`tab${show === k ? " active" : ""}`}
                  aria-pressed={show === k}
                  onClick={() => setShow(k)}
                >
                  {k === "unshared" ? "not shared" : k}
                  <span className="cnt">{counts[k]}</span>
                </button>
              ))}
            </nav>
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

          {!list.length && <p className="note">Nothing matches.</p>}
          {months.map(({ ym, txs }) => {
            const tot = monthTotals.get(ym);
            return (
              <section key={ym} className="mn-month">
                <h2 className="shead">
                  {monthLabel(ym)}
                  {tot && (
                    <span>
                      spent {formatMoney(tot.spent)}
                      {tot.mine !== tot.spent && ` · your share ${formatMoney(tot.mine)}`}
                    </span>
                  )}
                </h2>
                <ul className="mn-list">
                  {txs.map(tx => (
                    <li key={tx.id}>
                      <button type="button" className="mn-tx" onClick={() => setOpen({ kind: "share", id: tx.id })}>
                        <span className="mn-date">{dayLabel(tx.date)}</span>
                        <span className="mn-desc">
                          {tx.description}
                          {sharesOf.has(tx.id) && (
                            <span className="mn-who">
                              {sharesOf.get(tx.id)!.map(s => (
                                <span key={s.id} className={`chip${s.settledAt ? "" : " accent"}`} title={s.settledAt ? "settled" : "owes you"}>
                                  {nameOf.get(s.friendId)} {formatMoney(s.amount)}
                                  {s.settledAt && " ✓"}
                                </span>
                              ))}
                            </span>
                          )}
                        </span>
                        <span className={`mn-amt${tx.amount < 0 ? " in" : ""}`}>{amountText(tx.amount)}</span>
                      </button>
                    </li>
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

          <section className="mn-docs">
            <h2 className="shead">
              statements <span>{documents.length}</span>
            </h2>
            <ul>
              {documents.map(d => (
                <li key={d.id}>
                  <span>{d.name}</span>
                  <span className="note">{transactions.filter(tx => tx.documentId === d.id).length} transactions</span>
                  <button type="button" className="textlink" onClick={() => removeDocument(d.id, d.name)}>
                    remove
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {open?.kind === "upload" && <UploadDialog onImport={imported} onCancel={() => setOpen(null)} />}
      {sharing && (
        <ShareDialog
          tx={sharing}
          friends={friends}
          shares={sharesOf.get(sharing.id) ?? []}
          onAddFriend={addFriend}
          onSave={shares => saveShares(sharing.id, shares)}
          onCancel={() => setOpen(null)}
        />
      )}
      {dialog}
    </>
  );
}
