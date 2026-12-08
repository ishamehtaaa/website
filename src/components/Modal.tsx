"use client";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

// A form in a native <dialog>: the browser handles stacking, focus and Escape.
// A bottom sheet on phones, a centred card on desktop (see globals.css).
//
// Enter submits through the form itself, so it always means the primary
// button, never whatever button has focus. Cmd/Ctrl+Enter submits from a
// textarea.
export function Modal({
  title,
  okLabel = "add",
  onSubmit,
  onCancel,
  children,
  actions,
}: {
  title: string;
  okLabel?: string;
  onSubmit: (data: FormData) => void;
  onCancel: () => void;
  children?: ReactNode;
  // replaces the default cancel / ok buttons
  actions?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();

    // The on-screen keyboard shrinks only the visual viewport, so a bottom
    // sheet would sit under the keys. Lift it by the overlap.
    const vv = window.visualViewport;
    if (!vv) return;
    const lift = () => {
      const gap = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      dialog.style.transform = gap ? `translateY(${-gap}px)` : "";
    };
    vv.addEventListener("resize", lift);
    vv.addEventListener("scroll", lift);
    return () => {
      vv.removeEventListener("resize", lift);
      vv.removeEventListener("scroll", lift);
    };
  }, []);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onSubmit(new FormData(e.currentTarget));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.currentTarget.requestSubmit();
    }
  };

  return (
    <dialog
      ref={ref}
      className="sheet"
      onCancel={e => {
        e.preventDefault();
        onCancel();
      }}
      // the dialog has no padding, so a press on the dialog itself is on the backdrop
      onMouseDown={e => e.target === ref.current && onCancel()}
    >
      <form className="modal" autoComplete="off" onSubmit={submit} onKeyDown={onKeyDown}>
        <h2>{title}</h2>
        {children}
        <div className="actions">
          {actions ?? (
            <>
              <button type="button" className="btn-cancel" onClick={onCancel}>
                cancel
              </button>
              <button type="submit" className="btn-ok">
                {okLabel}
              </button>
            </>
          )}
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
    ask<true>(done => <Modal title={title} okLabel={okLabel} onSubmit={() => done(true)} onCancel={() => done(null)} />).then(
      Boolean,
    );

  return { dialog, ask, confirm };
}
