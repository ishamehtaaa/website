"use client";
import { Modal } from "@/components/modal";
import { dayText } from "@/lib/dates";
import { plural } from "@/lib/text";
import type { MoneyState } from "@/lib/types";
import type { Books } from "@/features/money/lib/books";

type Document = MoneyState["documents"][number];

// Every statement I've added: how much is in it, which columns its
// descriptions come from, and taking it out again.
export function StatementsDialog({
  documents,
  books,
  onColumns,
  onRemove,
  onClose,
}: {
  documents: Document[];
  books: Books;
  onColumns: (d: Document) => void;
  onRemove: (d: Document) => void;
  onClose: () => void;
}) {
  return (
    <Modal title="statements" okLabel="done" look="good" onlyOk onSubmit={onClose} onCancel={onClose}>
      {!documents.length && <p className="note">no statements left.</p>}
      <ul className="mn-docs">
        {documents.map(d => {
          const dates = (books.inDocument.get(d.id) ?? []).map(tx => tx.date).sort();
          return (
            <li key={d.id}>
              <span className="mn-doc-name">{d.name}</span>
              <span className="note">
                {plural(dates.length, "transaction")}
                {dates.length > 0 && ` · ${dayText(dates[0])} to ${dayText(dates.at(-1)!)}`}
              </span>
              <span className="mn-doc-actions">
                <button type="button" className="btn" onClick={() => onColumns(d)}>
                  columns
                </button>
                <button type="button" className="btn" onClick={() => onRemove(d)}>
                  remove
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
