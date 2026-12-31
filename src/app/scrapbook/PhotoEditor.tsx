"use client";
import { useEffect, useRef, useState } from "react";
import { Field, Modal } from "@/components/Modal";
import { errorMessage } from "@/lib/api";
import type { Item, PhotoCrop } from "@/lib/types";
import { downscale } from "@/lib/photos";

type Photo = { content: string; caption: string };
const full = { left: 0, top: 0, right: 1, bottom: 1 };
type Crop = typeof full;
const corners = ["top left", "top right", "bottom left", "bottom right"] as const;
type Corner = typeof corners[number];
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

// Fractions of the rotated image. Draw from the original on every turn
// and on export, so a small crop still has the original pixels.
function draw(canvas: HTMLCanvasElement, image: HTMLImageElement, turns: number, crop: Crop) {
  const w = turns % 2 ? image.naturalHeight : image.naturalWidth;
  const h = turns % 2 ? image.naturalWidth : image.naturalHeight;
  const width = (crop.right - crop.left) * w;
  const height = (crop.bottom - crop.top) * h;
  const scale = Math.min(1, 1000 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.translate((0.5 - crop.left) * w, (0.5 - crop.top) * h);
  ctx.rotate(turns * Math.PI / 2);
  ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
}

type EditorProps = { done: (saved: true | null) => void } & (
  | { file: File; title: string; upload: (photo: Photo) => Promise<void> }
  | { item: Item; save: (changes: { caption: string; crop: PhotoCrop }) => Promise<void> }
);

export function PhotoEditor(props: EditorProps) {
  const item = "item" in props ? props.item : null;
  const source = "file" in props ? props.file : `/api/items/${props.item.id}/image?original=1`;
  const { done } = props;
  const pointer = useRef({ x: 0, y: 0 });
  const preview = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement>();
  const [error, setError] = useState("");
  const [turns, setTurns] = useState(item?.crop?.turns ?? 0);
  const [crop, setCrop] = useState<Crop>(item?.crop ?? full);
  const [cropping, setCropping] = useState(false);

  useEffect(() => {
    const url = typeof source === "string" ? source : URL.createObjectURL(source);
    const img = new Image();
    img.onload = () => setImage(img);
    img.onerror = () => setError("couldn't open this photo");
    img.src = url;
    if (typeof source !== "string") return () => URL.revokeObjectURL(url);
  }, [source]);

  const frame = cropping ? full : crop;
  useEffect(() => {
    if (image && preview.current) draw(preview.current, image, turns, frame);
  }, [image, turns, frame]);

  function turn() {
    setTurns((turns + 1) % 4);
    setCrop({ left: 1 - crop.bottom, top: crop.left, right: 1 - crop.top, bottom: crop.right });
  }

  function move(corner: Corner, dx: number, dy: number) {
    setCrop(c => {
      const next = { ...c };
      if (corner.includes("left")) next.left = clamp(c.left + dx, 0, c.right - 0.1);
      else next.right = clamp(c.right + dx, c.left + 0.1, 1);
      if (corner.includes("top")) next.top = clamp(c.top + dy, 0, c.bottom - 0.1);
      else next.bottom = clamp(c.bottom + dy, c.top + 0.1, 1);
      return next;
    });
  }

  async function submit(data: FormData) {
    if (!image) return;
    try {
      const caption = String(data.get("caption") ?? "").trim();
      if ("save" in props) {
        await props.save({ caption, crop: { ...crop, turns } });
        return done(true);
      }
      let content;
      if (!turns && crop.left === 0 && crop.top === 0 && crop.right === 1 && crop.bottom === 1) {
        content = await downscale(props.file);
      } else {
        const canvas = document.createElement("canvas");
        draw(canvas, image, turns, crop);
        content = canvas.toDataURL("image/webp", 0.9);
      }
      if (!content || content === "data:,") throw new Error();
      await props.upload({ content, caption });
      done(true);
    } catch (err) {
      setError(errorMessage(err, "couldn't save this photo. try again"));
    }
  }

  return (
    <Modal title={"title" in props ? props.title : "edit photo"} okLabel={item ? "save" : "add"} okDisabled={!image} onCancel={() => done(null)} onSubmit={submit}>
      {error && <p role="alert">{error}</p>}
      <div className="photo-preview">
        <canvas ref={preview} role="img" aria-label="photo preview" />
        {image && cropping && (
          <div className="crop-box" style={{
            left: `${crop.left * 100}%`, top: `${crop.top * 100}%`,
            right: `${(1 - crop.right) * 100}%`, bottom: `${(1 - crop.bottom) * 100}%`,
          }}>
            {corners.map(corner => (
              <button
                key={corner}
                type="button"
                className={corner}
                aria-label={`crop ${corner}, drag or use arrow keys`}
                onPointerDown={e => {
                  pointer.current = { x: e.clientX, y: e.clientY };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={e => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const r = preview.current!.getBoundingClientRect();
                  move(corner, (e.clientX - pointer.current.x) / r.width, (e.clientY - pointer.current.y) / r.height);
                  pointer.current = { x: e.clientX, y: e.clientY };
                }}
                onKeyDown={e => {
                  if (!e.key.startsWith("Arrow")) return;
                  e.preventDefault();
                  move(corner, e.key === "ArrowLeft" ? -0.01 : e.key === "ArrowRight" ? 0.01 : 0,
                    e.key === "ArrowUp" ? -0.01 : e.key === "ArrowDown" ? 0.01 : 0);
                }}
              />
            ))}
          </div>
        )}
      </div>
      <div className="photo-tools">
        <button type="button" className="btn" aria-pressed={cropping} onClick={() => setCropping(!cropping)}>{cropping ? "done cropping" : "crop"}</button>
        <button type="button" className="btn" onClick={turn}>rotate ↻</button>
        <button type="button" className="textlink" onClick={() => { setCrop(full); setTurns(0); setCropping(false); if (image) setError(""); }}>reset</button>
      </div>
      <Field label="caption (optional)">
        <input name="caption" defaultValue={item?.caption ?? ""} placeholder="say something…" maxLength={200} />
      </Field>
    </Modal>
  );
}
