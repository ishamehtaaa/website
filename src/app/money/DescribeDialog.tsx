"use client";
import { useMemo, useState } from "react";
import { Modal } from "@/components/Modal";
import { amountText, describe, recordColumns, type SourceField } from "@/lib/statements";
import type { MoneyTransaction } from "@/lib/types";

const PREVIEW = 6;

// Pick again which columns make up a statement's descriptions, from the
// records its transactions kept. Splits and everything else stay put.
export function DescribeDialog({
  name,
  transactions,
  onSave,
  onCancel,
}: {
  name: string;
  transactions: MoneyTransaction[];
  onSave: (columns: string[]) => Promise<void>;
  onCancel: () => void;
}) {
  const recorded = useMemo(
    () => transactions.filter((tx): tx is MoneyTransaction & { source: SourceField[] } => !!tx.source?.length),
    [transactions],
  );
  const all = useMemo(() => recordColumns(recorded.map(tx => tx.source)), [recorded]);
  // to start: the columns whose values the descriptions already hold
  const [columns, setColumns] = useState(() =>
    all.filter(c => {
      const has = recorded.filter(tx => tx.source.some(([f, v]) => f === c && v));
      const used = has.filter(tx => tx.description.includes(tx.source.find(([f]) => f === c)![1]));
      return has.length > 0 && used.length / has.length >= 0.8;
    }),
  );
  const [busy, setBusy] = useState(false);

  const changed = recorded.filter(tx => describe(tx.source, columns) !== tx.description).length;
  const bare = transactions.length - recorded.length;

  async function save() {
    if (busy || !changed) return;
    setBusy(true);
    await onSave(columns);
    setBusy(false);
  }

  return (
    <Modal
      title={`descriptions in ${name}`}
      onSubmit={save}
      onCancel={onCancel}
      actions={
        <>
          <button type="button" className="btn" onClick={onCancel}>
            cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || !changed}>
            {busy ? "saving…" : changed ? `change ${changed}` : "no changes"}
          </button>
        </>
      }
    >
      <div className="mn-upload">
        {!recorded.length ? (
          <p className="note">
            These were added before statement records were kept, so there's nothing to rebuild them from. Add the file again
            with + statement to fill the records in, then come back.
          </p>
        ) : (
          <>
            <div className="field">
              <span>made from</span>
              <div className="mn-cols">
                {all.map(c => (
                  <label key={c} className="check">
                    <input
                      type="checkbox"
                      checked={columns.includes(c)}
                      onChange={e =>
                        setColumns(e.target.checked ? all.filter(x => x === c || columns.includes(x)) : columns.filter(x => x !== c))
                      }
                    />
                    {c.replace(/_/g, " ")}
                  </label>
                ))}
              </div>
            </div>
            <table className="mn-preview">
              <tbody>
                {recorded.slice(0, PREVIEW).map(tx => (
                  <tr key={tx.id}>
                    <td>{tx.date}</td>
                    <td>{describe(tx.source, columns)}</td>
                    <td className={tx.amount < 0 ? "in" : ""}>{amountText(tx.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="note">
              Splits, hidden ones and anything settled stay as they are.
              {bare > 0 && ` ${bare} added before statement records were kept won't change.`}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
