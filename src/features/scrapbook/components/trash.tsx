"use client";
import { useEffect, useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { attempt } from "@/components/flash";
import { LocalDate } from "@/components/local-date";
import { Modal } from "@/components/modal";
import { api } from "@/lib/api";
import type { Item, TrashedItem } from "@/lib/types";

// What's been removed from a board, by anyone, for me to put back where it was.
export function Trash({ slug, onPutBack, onClose }: { slug: string; onPutBack: (items: Item[]) => void; onClose: () => void }) {
  const url = `/api/boards/${slug}/trash`;
  const [items, setItems] = useState<TrashedItem[] | null>(null);

  useEffect(() => {
    attempt("couldn't open the trash", async () => setItems(await api<TrashedItem[]>(url)));
  }, [url]);

  // one thing, or everything
  const putBack = (id?: number) =>
    attempt("couldn't put that back", async () => {
      const back = await api<Item[]>(url, { body: { id } });
      const ids = new Set(back.map(it => it.id));
      setItems(list => list && list.filter(it => !ids.has(it.id)));
      onPutBack(back);
    });

  const empty = () =>
    attempt("couldn't empty the trash", async () => {
      await api(url, { method: "DELETE" });
      setItems([]);
    });

  return (
    <Modal
      title="trash"
      okLabel="done"
      onlyOk
      onSubmit={onClose}
      onCancel={onClose}
      start={
        !!items?.length && (
          <>
            <ConfirmButton label="empty trash" ask="delete it all for good?" onConfirm={empty} />
            <button type="button" className="btn" onClick={() => putBack()}>
              put all back
            </button>
          </>
        )
      }
    >
      {items && !items.length && <p className="meta">nothing in here</p>}
      {!!items?.length && (
        <ul className="trash">
          {items.map(it => (
            <li key={it.id}>
              {it.type === "image" && <img src={it.content} alt="" loading="lazy" />}
              <span className="what">
                {it.type === "image" ? it.caption || "photo" : it.content}
                <span className="meta">
                  removed <LocalDate value={it.deletedAt} options={{ month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }} />
                </span>
              </span>
              <button type="button" className="btn" onClick={() => putBack(it.id)}>
                put back
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
