"use client";
import { useState } from "react";
import { attempt, flash } from "@/components/flash";
import { Field, Modal, type useDialogs } from "@/components/modal";
import { askAboutLink } from "@/components/share-link";
import { api } from "@/lib/api";
import { usePopover } from "@/lib/hooks";
import { VISIBILITIES, type BoardSummary, type Item, type Visibility } from "@/lib/types";
import { Trash } from "./trash";

type Dialogs = ReturnType<typeof useDialogs>;

// "make …" menu labels, one per visibility
const MAKE: Record<Visibility, string> = {
  public: "make public",
  friends: "make friends-only",
  private: "make private",
};

// The owner's board tools: new board, trash, who can see it, share link, delete.
// The main board always stays public and can't be deleted.
export function BoardControls({
  board,
  shareUrl,
  onPutBack,
  ask,
  confirm,
}: {
  board: BoardSummary;
  shareUrl: string | null;
  // things put back from the trash, to show on the board again
  onPutBack: (items: Item[]) => void;
  ask: Dialogs["ask"];
  confirm: Dialogs["confirm"];
}) {
  const [share, setShare] = useState(shareUrl);
  const menu = usePopover();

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
    await attempt("couldn't create that board", async () => {
      const created = await api<BoardSummary>("/api/boards", { body: answer });
      window.location.href = `/scrapbook/${created.slug}`;
    });
  }

  const openTrash = () => ask(done => <Trash slug={board.slug} onPutBack={onPutBack} onClose={() => done(null)} />);

  const setVisibility = (visibility: Visibility) =>
    attempt("couldn't change that", async () => {
      await api(`/api/boards/${board.slug}`, { method: "PATCH", body: { visibility } });
      window.location.reload();
    });

  async function makeMain() {
    if (!(await confirm(`show “${board.title}” at /scrapbook? the previous board stays public at its own link.`, "make main"))) return;
    await attempt("couldn't change the main board", async () => {
      await api(`/api/boards/${board.slug}`, { method: "PATCH", body: { isDefault: true } });
      window.location.href = "/scrapbook";
    });
  }

  async function deleteBoard() {
    if (!(await confirm(`delete "${board.title}" and everything on it?`, "delete"))) return;
    await attempt("couldn't delete that board", async () => {
      await api(`/api/boards/${board.slug}`, { method: "DELETE" });
      window.location.href = "/scrapbook";
    });
  }

  async function newShareLink() {
    const { url } = await api<{ url: string }>(`/api/boards/${board.slug}/share`, { method: "POST" });
    setShare(url);
    return url;
  }

  // Anyone with the link can look at this board (not change it). Showing the
  // link again doesn't change it.
  async function showShare(path = share) {
    path ??= (await attempt("couldn't make a share link", newShareLink)) ?? null;
    if (!path) return;
    const choice = await askAboutLink(ask, {
      title: "share this board",
      label: "anyone with this link can look (but not change anything)",
      path,
    });
    if (choice === "new") return showShare(null);
    if (choice === "stop") {
      await attempt("couldn't change the share link", async () => {
        await api(`/api/boards/${board.slug}/share`, { method: "DELETE" });
        setShare(null);
        flash("the share link is off");
      });
    }
  }

  // one "board" button holding everything, so the toolbar stays short. A
  // choice closes the menu before it runs.
  const pick = (fn: () => unknown) => () => {
    menu.close();
    fn();
  };

  return (
    <>
      <button type="button" className="btn" {...menu.button} aria-label="board options">
        board ⋯
      </button>
      <div className="pop menu board-menu" {...menu.panel}>
        <button type="button" onClick={pick(newBoard)}>
          new board
        </button>
        <button type="button" onClick={pick(openTrash)}>
          trash
        </button>
        {!board.isDefault && (
          <>
            {board.visibility === "public" && (
              <button type="button" onClick={pick(makeMain)}>make main</button>
            )}
            {VISIBILITIES.filter(v => v !== board.visibility).map(v => (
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
    </>
  );
}
