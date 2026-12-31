"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { liftAboveKeyboard, submitOnModEnter } from "@/lib/hooks";
import { okToLeave, useUnsaved } from "@/lib/unsaved";

// A form in a native <dialog>: the browser handles stacking, focus and Escape.
// A bottom sheet on phones, a centred card on desktop (see globals.css).
//
// Enter submits through the form itself, so it always means the primary
// button, never whatever button has focus. Cmd/Ctrl+Enter submits from a
// textarea. While onSubmit is still going, a second press does nothing.
// Once something in it has been changed, Escape and a press outside ask before
// throwing it away (cancel is clear enough on its own).
export function Modal({
  title,
  okLabel = "add",
  look = "primary towel",
  okDisabled = false,
  onlyOk = false,
  start,
  onSubmit,
  onCancel,
  children,
}: {
  title: string;
  okLabel?: string;
  look?: "primary" | "primary towel" | "primary plank" | "good"; // see .btn in globals.css
  okDisabled?: boolean;
  // nothing to cancel, just ok
  onlyOk?: boolean;
  // more buttons, apart from cancel and ok
  start?: ReactNode;
  onSubmit: (data: FormData) => unknown;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  useUnsaved(touched);

  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();

    return liftAboveKeyboard(dialog);
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || okDisabled) return;
    const data = new FormData(e.currentTarget);
    setBusy(true);
    await onSubmit(data);
    setBusy(false);
  }

  return (
    <dialog
      ref={ref}
      className="sheet"
      onCancel={e => {
        e.preventDefault();
        if (okToLeave()) onCancel();
      }}
      // the dialog has no padding, so a press on the dialog itself is on the backdrop
      onMouseDown={e => e.target === ref.current && okToLeave() && onCancel()}
    >
      <form
        className="modal form"
        autoComplete="off"
        onSubmit={submit}
        onKeyDown={submitOnModEnter}
        onInput={() => setTouched(true)}
        onDrop={() => setTouched(true)}
      >
        <h2>{title}</h2>
        {children}
        <div className="actions">
          {start && <span className="start">{start}</span>}
          {!onlyOk && (
            <button type="button" className="btn" onClick={onCancel}>
              cancel
            </button>
          )}
          <button type="submit" className={`btn ${look}`} disabled={busy || okDisabled}>
            {okLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

// Dialogs as promises: `const text = await ask(done => <Modal ... />)`.
// Render `dialog` somewhere in the component.
export function useDialogs() {
  const [dialog, setDialog] = useState<ReactNode>(null);

  function ask<T>(render: (done: (value: T | null) => void) => ReactNode): Promise<T | null> {
    return new Promise(resolve => {
      setDialog(
        render(value => {
          setDialog(null);
          resolve(value);
        }),
      );
    });
  }

  const confirm = (title: string, okLabel = "remove") =>
    ask<true>(done => <Modal title={title} okLabel={okLabel} look="primary" onSubmit={() => done(true)} onCancel={() => done(null)} />).then(
      Boolean,
    );

  return { dialog, ask, confirm };
}
