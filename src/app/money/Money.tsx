"use client";
import { useMemo, useState } from "react";
import { flash } from "@/components/Flash";
import { Field, Modal, useDialogs } from "@/components/Modal";
import { TopBar } from "@/components/TopBar";
import { api, errorMessage } from "@/lib/api";
import { amountText, formatMoney } from "@/lib/statements";
import type { MoneyFriend, MoneySplit, MoneyState, MoneyTransaction, ShareInput, StatementRow } from "@/lib/types";
import { DescribeDialog } from "./DescribeDialog";
import { SettleDialog } from "./SettleDialog";
import { ShareDialog } from "./ShareDialog";
import { UploadDialog } from "./UploadDialog";

// hidden: only what I've hidden. The others leave hidden things out, except
// in one friend's view, which shows everything split with them.
type Show = "all" | "shared" | "unshared" | "hidden";
type Open = { kind: "upload" } | { kind: "docs" } | { kind: "describe"; id: number } | { kind: "settle"; id: number } | { kind: "share"; id: number } | null;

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
  const { dialog, ask, confirm } = useDialogs();

  const { transactions, friends, documents, splits } = state;

  const sharesOf = useMemo(() => {
    const m = new Map<number, MoneySplit[]>();
    for (const s of splits) m.set(s.transactionId, [...(m.get(s.transactionId) ?? []), s]);
    return m;
  }, [splits]);
  // transfer -> the friend it paid back for
  const paidBy = useMemo(() => new Map(splits.flatMap(s => (s.paidWith ? [[s.paidWith, s.friendId] as const] : []))), [splits]);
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
    if (show === "hidden" ? !tx.hidden : tx.hidden && friendId === null) return false;
    if (show === "shared" && !shares) return false;
    if (show === "unshared" && shares) return false;
    // one friend: what's split with them, and the transfers they paid back with
    if (friendId !== null && !shares?.some(s => s.friendId === friendId) && paidBy.get(tx.id) !== friendId) return false;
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
    if (tx.amount <= 0 || (tx.hidden && show !== "hidden")) continue;
    const ym = tx.date.slice(0, 7);
    const theirs = (sharesOf.get(tx.id) ?? []).reduce((n, s) => n + s.amount, 0);
    const o = monthTotals.get(ym) ?? { spent: 0, mine: 0 };
    monthTotals.set(ym, { spent: o.spent + tx.amount, mine: o.mine + tx.amount - theirs });
  }

  const visible = transactions.filter(tx => !tx.hidden);
  const counts = {
    all: visible.length,
    shared: visible.filter(tx => sharesOf.has(tx.id)).length,
    unshared: visible.filter(tx => !sharesOf.has(tx.id)).length,
    hidden: transactions.length - visible.length,
  };
  const tabs = (["all", "shared", "unshared", "hidden"] as const).filter(k => k !== "hidden" || counts.hidden || show === "hidden");

  // ---- changes ----

  async function imported(name: string, rows: StatementRow[]) {
    try {
      const res = await api<{ added: number; skipped: number; filled: number; state: MoneyState }>("/api/money/documents", {
        body: { name, rows },
      });
      setState(res.state);
      setOpen(null);
      const filled = res.filled ? `, filled in ${res.filled} statement record${res.filled === 1 ? "" : "s"}` : "";
      flash(
        res.added
          ? `added ${res.added} transaction${res.added === 1 ? "" : "s"}${res.skipped ? ` (${res.skipped} already here)` : ""}${filled}`
          : `everything in that file is already here${filled}`,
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

  async function setHidden(tx: MoneyTransaction, hidden: boolean) {
    try {
      const fresh = await api<MoneyTransaction>(`/api/money/transactions/${tx.id}/hidden`, { method: "PUT", body: { hidden } });
      setState(s => ({ ...s, transactions: s.transactions.map(x => (x.id === tx.id ? fresh : x)) }));
      setOpen(null);
      flash(hidden ? "hidden: it's under the hidden tab now" : "it's back");
    } catch (err) {
      flash(errorMessage(err, "couldn't change that"));
    }
  }

  const setToken = (id: number, shareToken: string | null) =>
    setState(s => ({ ...s, friends: s.friends.map(f => (f.id === id ? { ...f, shareToken } : f)) }));

  // A friend's read-only report: what they owe and for what, always current.
  // Showing the link again doesn't change it; "new link" turns the old one off.
  async function showReport(f: MoneyFriend, fresh = false) {
    let token = fresh ? null : f.shareToken;
    try {
      if (!token) {
        token = (await api<{ shareToken: string }>(`/api/money/friends/${f.id}/report`, { method: "POST" })).shareToken;
        setToken(f.id, token);
      }
    } catch (err) {
      return flash(errorMessage(err, "couldn't make a link"));
    }
    const url = `${window.location.origin}/owed/${token}`;
    navigator.clipboard?.writeText(url).then(
      () => flash("link copied"),
      () => {},
    );

    const choice = await ask<"done" | "rotate" | "stop">(done => (
      <Modal
        title={`${f.name}'s report`}
        onCancel={() => done(null)}
        onSubmit={() => done("done")}
        actions={
          <>
            <button type="button" className="btn" onClick={() => done("stop")}>
              stop sharing
            </button>
            <button type="button" className="btn" onClick={() => done("rotate")}>
              new link
            </button>
            <button type="submit" className="btn primary">
              done
            </button>
          </>
        }
      >
        <Field label={`send this to ${f.name}: what they owe you and for what (and what they've paid back)`}>
          <input readOnly value={url} onFocus={e => e.currentTarget.select()} />
        </Field>
        <p className="mn-report-open">
          <a className="textlink" href={url} target="_blank" rel="noreferrer">
            see what they'll see
          </a>
        </p>
      </Modal>
    ));

    try {
      if (choice === "rotate") showReport(f, true);
      else if (choice === "stop") {
        setToken(f.id, (await api<{ shareToken: null }>(`/api/money/friends/${f.id}/report`, { method: "DELETE" })).shareToken);
        flash("that link is off");
      }
    } catch (err) {
      flash(errorMessage(err, "couldn't change the link"));
    }
  }

  async function settle(f: MoneyFriend, splitIds: number[], paidWith: number | null) {
    try {
      const all = await api<MoneySplit[]>(`/api/money/friends/${f.id}/settle`, { body: { splitIds, paidWith } });
      setState(s => ({ ...s, splits: all }));
      setOpen(null);
      flash(owed.get(f.id)?.count === splitIds.length ? `all square with ${f.name}` : `settled ${splitIds.length} with ${f.name}`);
    } catch (err) {
      flash(errorMessage(err, "couldn't settle up"));
    }
  }

  async function unlink(tx: MoneyTransaction) {
    try {
      const all = await api<MoneySplit[]>(`/api/money/transactions/${tx.id}/payment`, { method: "DELETE" });
      setState(s => ({ ...s, splits: all }));
      setOpen(null);
      flash("unlinked: those are open again");
    } catch (err) {
      flash(errorMessage(err, "couldn't unlink it"));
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

  async function redescribe(id: number, columns: string[]) {
    try {
      setState(await api<MoneyState>(`/api/money/documents/${id}/descriptions`, { method: "PUT", body: { columns } }));
      setOpen({ kind: "docs" });
      flash("descriptions changed");
    } catch (err) {
      flash(errorMessage(err, "couldn't change them"));
    }
  }

  const picked = friendId === null ? null : (friends.find(f => f.id === friendId) ?? null);
  const describing = open?.kind === "describe" ? documents.find(d => d.id === open.id) : undefined;
  const settling = open?.kind === "settle" ? friends.find(f => f.id === open.id) : undefined;
  const sharing = open?.kind === "share" ? transactions.find(tx => tx.id === open.id) : undefined;

  return (
    <>
      <TopBar title="money">
        {documents.length > 0 && (
          <button type="button" className="btn" onClick={() => setOpen({ kind: "docs" })}>
            statements
          </button>
        )}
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
                  <button type="button" className="btn good" onClick={() => setOpen({ kind: "settle", id: picked.id })}>
                    settle up
                  </button>
                )}
                <button type="button" className="btn" onClick={() => showReport(picked)}>
                  report
                </button>
                <button type="button" className="btn" onClick={() => removeFriend(picked)}>
                  remove
                </button>
              </span>
            </div>
          )}

          <div className="mn-controls">
            <nav className="tabs" aria-label="show">
              {tabs.map(k => (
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
                          {paidBy.has(tx.id) && (
                            <span className="mn-who">
                              <span className="chip" title="paid you back">
                                from {nameOf.get(paidBy.get(tx.id)!)} ✓
                              </span>
                            </span>
                          )}
                          {tx.hidden && show !== "hidden" && <span className="chip mn-hidden">hidden</span>}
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
        </>
      )}

      {open?.kind === "docs" && (
        <Modal
          title="statements"
          onSubmit={() => setOpen(null)}
          onCancel={() => setOpen(null)}
          actions={
            <button type="submit" className="btn primary">
              done
            </button>
          }
        >
          {documents.length ? (
            <ul className="mn-docs">
              {documents.map(d => {
                const dates = transactions.filter(tx => tx.documentId === d.id).map(tx => tx.date).sort();
                const span = dates.length
                  ? `${dayLabel(dates[0])} ${dates[0].slice(0, 4)} to ${dayLabel(dates.at(-1)!)} ${dates.at(-1)!.slice(0, 4)}`
                  : "";
                return (
                  <li key={d.id}>
                    <span className="mn-doc-name">{d.name}</span>
                    <span className="note">
                      {dates.length} transaction{dates.length === 1 ? "" : "s"}
                      {span && ` · ${span}`}
                    </span>
                    <span className="mn-doc-actions">
                      <button type="button" className="btn" onClick={() => setOpen({ kind: "describe", id: d.id })}>
                        columns
                      </button>
                      <button type="button" className="btn" onClick={() => removeDocument(d.id, d.name)}>
                        remove
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="note">No statements left.</p>
          )}
        </Modal>
      )}
      {settling && (
        <SettleDialog
          friend={settling}
          open={splits.filter(s => s.friendId === settling.id && !s.settledAt)}
          transactions={transactions}
          takenBy={paidBy}
          onSettle={(ids, paidWith) => settle(settling, ids, paidWith)}
          onCancel={() => setOpen(null)}
        />
      )}
      {describing && (
        <DescribeDialog
          name={describing.name}
          transactions={transactions.filter(tx => tx.documentId === describing.id)}
          onSave={columns => redescribe(describing.id, columns)}
          onCancel={() => setOpen({ kind: "docs" })}
        />
      )}
      {open?.kind === "upload" && <UploadDialog onImport={imported} onCancel={() => setOpen(null)} />}
      {sharing && (
        <ShareDialog
          tx={sharing}
          friends={friends}
          shares={sharesOf.get(sharing.id) ?? []}
          onAddFriend={addFriend}
          onSave={shares => saveShares(sharing.id, shares)}
          onHide={hidden => setHidden(sharing, hidden)}
          paidBack={(() => {
            const paid = splits.filter(s => s.paidWith === sharing.id);
            if (!paid.length) return undefined;
            return {
              name: nameOf.get(paid[0].friendId) ?? "",
              count: paid.length,
              total: paid.reduce((n, s) => n + s.amount, 0),
              onUnlink: async () => {
                if (await confirm(`Unlink this transfer? The ${paid.length === 1 ? "thing" : "things"} it paid back will be open again.`, "unlink")) {
                  unlink(sharing);
                }
              },
            };
          })()}
          onCancel={() => setOpen(null)}
        />
      )}
      {dialog}
    </>
  );
}
