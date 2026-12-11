"use client";
import { useEffect, useRef, useState } from "react";
import { flash } from "@/components/Flash";
import { Field, Modal, type useDialogs } from "@/components/Modal";
import { api, errorMessage } from "@/lib/api";
import type { BoardSummary } from "@/lib/types";

type Dialogs = ReturnType<typeof useDialogs>;
type Visibility = BoardSummary["visibility"];

// "make …" menu labels, one per visibility
const MAKE: Record<Visibility, string> = {
  public: "make public",
  friends: "make friends-only",
  private: "make private",
};

// The owner's board tools: new board, who can see it, share link, delete.
// The main board always stays public and can't be deleted.
export function BoardControls({
  board,
  shareUrl,
  ask,
  confirm,
}: {
  board: BoardSummary;
  shareUrl: string | null;
  ask: Dialogs["ask"];
  confirm: Dialogs["confirm"];
}) {
  const [share, setShare] = useState(shareUrl);
  const menu = useRef<HTMLDetailsElement>(null);

  // the menu closes on any press outside it, and on Escape
  useEffect(() => {
    const close = (e: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  async function newBoard() {
    const answer = await ask<{ title: string; visibility: string }>(done => (
      <Modal
        title="new board"
        okLabel="create"
        onCancel={() => done(null)}
        onSubmit={f => done({ title: String(f.get("title") ?? "").trim(), visibility: String(f.get("visibility")) })}
      >
        <Field label="name">
          <input name="title" placeholder="summer 2026…" maxLength={60} required />
        </Field>
        <Field label="who can see it">
          <select name="visibility" defaultValue="private">
            <option value="private">private (just me, and anyone I share it with)</option>
            <option value="friends">friends (anyone with my friend link can look)</option>
            <option value="public">public (anyone can add things)</option>
          </select>
        </Field>
      </Modal>
    ));
    if (!answer?.title) return;
    try {
      const created = await api<BoardSummary>("/api/boards", { body: answer });
      window.location.href = `/scrapbook/${created.slug}`;
    } catch (err) {
      flash(errorMessage(err, "couldn't create that board"));
    }
  }

  async function setVisibility(visibility: Visibility) {
    try {
      await api(`/api/boards/${board.slug}`, { method: "PATCH", body: { visibility } });
      window.location.reload();
    } catch (err) {
      flash(errorMessage(err, "couldn't change that"));
    }
  }

  async function deleteBoard() {
    if (!(await confirm(`delete "${board.title}" and everything on it?`, "delete"))) return;
    try {
      await api(`/api/boards/${board.slug}`, { method: "DELETE" });
      window.location.href = "/scrapbook";
    } catch (err) {
      flash(errorMessage(err, "couldn't delete that board"));
    }
  }

  async function newShareLink() {
    const { url } = await api<{ url: string }>(`/api/boards/${board.slug}/share`, { method: "POST" });
    setShare(url);
    return url;
  }

  // Anyone with the link can look at this board (not change it). Showing the
  // link again doesn't change it; "new link" turns the old one off.
  async function showShare(known?: string) {
    let url = known ?? share;
    try {
      url ??= await newShareLink();
    } catch (err) {
      return flash(errorMessage(err, "couldn't make a share link"));
    }
    const full = `${window.location.origin}${url}`;
    navigator.clipboard?.writeText(full).then(
      () => flash("link copied"),
      () => {},
    );

    const choice = await ask<"done" | "rotate" | "stop">(done => (
      <Modal
        title="share this board"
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
        <Field label="anyone with this link can look (but not change anything)">
          <input readOnly value={full} onFocus={e => e.currentTarget.select()} />
        </Field>
      </Modal>
    ));

    try {
      if (choice === "rotate") {
        showShare(await newShareLink());
      } else if (choice === "stop") {
        await api(`/api/boards/${board.slug}/share`, { method: "DELETE" });
        setShare(null);
        flash("the share link is off");
      }
    } catch (err) {
      flash(errorMessage(err, "couldn't change the share link"));
    }
  }

  // one "board" button holding everything, so the toolbar stays short; a
  // choice closes the menu before it runs
  const pick = (fn: () => unknown) => (e: React.MouseEvent<HTMLButtonElement>) => {
    if (menu.current) menu.current.open = false;
    fn();
  };

  return (
    <details className="menu owner-controls" ref={menu}>
      <summary className="btn" aria-label="board options">
        board ⋯
      </summary>
      <div className="menu-list">
        <button type="button" onClick={pick(newBoard)}>
          new board
        </button>
        {!board.isDefault && (
          <>
            {(Object.keys(MAKE) as Visibility[])
              .filter(v => v !== board.visibility)
              .map(v => (
                <button key={v} type="button" onClick={pick(() => setVisibility(v))}>
                  {MAKE[v]}
                </button>
              ))}
            {board.visibility !== "public" && (
              <button type="button" onClick={pick(() => showShare())}>
                share link
              </button>
            )}
            <hr />
            <button type="button" className="danger" onClick={pick(deleteBoard)}>
              delete board
            </button>
          </>
        )}
      </div>
    </details>
  );
}
