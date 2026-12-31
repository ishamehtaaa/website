"use client";

import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import { downscale } from "@/lib/photos";
import { MAX_PICTURES } from "@/lib/types";
import { pictureUrl } from "./picture-grid";

// The pictures on a post or an update while it's being written: pick, paste or
// drop as many as you like, put them in order, take them off. Each uploads as
// soon as it's picked; saving the form sends just their ids, in order.

const imagesIn = (data: DataTransfer) => Array.from(data.files).filter(f => f.type.startsWith("image/"));

export function usePictures(saved: number[] = []) {
  const [ids, setIds] = useState(saved);
  const [uploading, setUploading] = useState(0); // how many are still to go
  const [error, setError] = useState("");

  async function add(files: File[]) {
    if (!files.length || uploading) return;
    const room = MAX_PICTURES - ids.length;
    const problems = files.length > room ? [`${MAX_PICTURES} pictures at most`] : [];
    const chosen = files.slice(0, Math.max(0, room));
    setError("");
    setUploading(chosen.length);
    // one at a time, so they stay in the order they were picked
    for (const file of chosen) {
      try {
        const image = await downscale(file, 1600);
        if (!image) problems.push(`couldn’t read ${file.name}`);
        else {
          const { id } = await api<{ id: number }>("/api/pictures", { body: { image } });
          setIds(now => [...now, id]);
        }
      } catch (err) {
        problems.push(`${file.name}: ${errorMessage(err, "couldn’t upload that")}`);
      }
      setUploading(n => n - 1);
    }
    setError(problems.join(". "));
  }

  return {
    ids,
    uploading,
    error,
    add,
    remove: (id: number) => setIds(now => now.filter(i => i !== id)),
    move: (id: number, by: -1 | 1) =>
      setIds(now => {
        const at = now.indexOf(id);
        return now.toSpliced(at, 1).toSpliced(Math.max(0, at + by), 0, id);
      }),
    // for the <form>: pasted or dropped images become pictures; pasted text pastes as usual
    formProps: {
      onPaste: (e: ClipboardEvent) => {
        const files = imagesIn(e.clipboardData);
        if (!files.length) return;
        e.preventDefault();
        add(files);
      },
      onDragOver: (e: DragEvent) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      },
      onDrop: (e: DragEvent) => {
        const files = imagesIn(e.dataTransfer);
        if (!files.length) return;
        e.preventDefault();
        add(files);
      },
    },
  };
}

export function PictureField({ pictures }: { pictures: ReturnType<typeof usePictures> }) {
  const { ids, uploading, error, add, remove, move } = pictures;
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <div className="picture-field">
      {ids.length > 0 && (
        <ol className="picture-edit">
          {ids.map((id, i) => (
            <li key={id}>
              <img src={pictureUrl(id)} alt={`picture ${i + 1}`} />
              {i > 0 && (
                <button type="button" className="picture-earlier" aria-label={`move picture ${i + 1} earlier`} title="move earlier" onClick={() => move(id, -1)}>
                  ←
                </button>
              )}
              {i < ids.length - 1 && (
                <button type="button" className="picture-later" aria-label={`move picture ${i + 1} later`} title="move later" onClick={() => move(id, 1)}>
                  →
                </button>
              )}
              <button type="button" className="picture-remove" aria-label={`remove picture ${i + 1}`} title="remove" onClick={() => remove(id)}>
                ×
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="form-actions">
        <button type="button" className="btn" disabled={uploading > 0 || ids.length >= MAX_PICTURES} onClick={() => fileInput.current?.click()}>
          {uploading ? `adding ${uploading}…` : "+ pictures"}
        </button>
        {!ids.length && !uploading && <span className="hint">or paste or drop some in</span>}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={e => {
          add(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </div>
  );
}
