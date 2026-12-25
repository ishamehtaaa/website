"use client";
import { flash } from "./Flash";
import { Field, Modal, type useDialogs } from "./Modal";
import { Out } from "./Out";

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// Shows a secret link to copy, and asks what else to do with it: nothing, swap it for
// a new one ("new", which turns the old one off), or turn it off ("stop").
export async function askAboutLink(
  ask: ReturnType<typeof useDialogs>["ask"],
  { title, label, path }: { title: string; label: string; path: string },
) {
  const url = window.location.origin + path;
  return ask<"new" | "stop">(done => (
    <Modal
      title={title}
      okLabel="copy link"
      look="good"
      onSubmit={async () => {
        const copied = await copyText(url);
        flash(copied ? "link copied" : "couldn't copy it. hold or select the link to copy it yourself");
        if (copied) done(null);
      }}
      onCancel={() => done(null)}
      start={
        <>
          <button type="button" className="btn" onClick={() => done("stop")}>
            stop sharing
          </button>
          <button type="button" className="btn" onClick={() => done("new")}>
            new link
          </button>
        </>
      }
    >
      <Field label={label}>
        <input readOnly value={url} onFocus={e => e.currentTarget.select()} />
      </Field>
      <Out className="textlink see" href={url}>
        see what they&apos;ll see
      </Out>
    </Modal>
  ));
}
