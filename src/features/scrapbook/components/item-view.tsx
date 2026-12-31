"use client";
import { useRef, useState } from "react";
import { useDrag, useGesture } from "@use-gesture/react";
import { Out } from "@/components/out";
import { cx } from "@/lib/text";
import { MAX_SCALE, MIN_SCALE, type Item } from "@/lib/types";
import { isHttpUrl } from "@/lib/url";

export type Pos = { x: number; y: number; scale: number; rotation: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const tilt = (degrees: number) => Math.abs(degrees) < 2 ? 0 : clamp(Math.round(degrees * 10) / 10, -45, 45);

// One thing on the board. While it's being moved or resized its position lives
// here, so only this item re-renders on each frame; the board hears about it
// once, on release (onPlace).
//
//   mouse: drag to move, drag the corner grip to resize
//   touch: hold then drag to move (a plain swipe scrolls the board), pinch or
//          the grip to resize
//   tap/click: select, which shows the grip and the edit and × buttons
//   double-click: edit
//   keys, on a focused item: arrows move it, Enter edits, Delete removes
//
// Telling a drag from a tap is done here (moved), not by the library's
// filterTaps: with a hold before dragging, that swallows every quick tap on a
// touchscreen, so nothing on the board could be pressed.
export function ItemView({
  item,
  pos,
  editable,
  selected,
  register,
  onSelect,
  onLift,
  onPlace,
  onDelete,
  onEdit,
  onImageLoad,
}: {
  item: Item;
  pos: Pos;
  editable: boolean;
  selected: boolean;
  register: (id: number, el: HTMLDivElement | null) => void;
  onSelect: (id: number | null) => void;
  onLift: (id: number) => void;
  onPlace: (id: number, pos: Pos) => void;
  onDelete: (id: number) => void;
  // left out when the viewer can't change what things say
  onEdit?: (id: number) => void;
  onImageLoad: () => void;
}) {
  const [live, setLive] = useState<Pos | null>(null);
  const [dragging, setDragging] = useState(false);
  const shown = live ?? pos;
  const el = useRef<HTMLDivElement | null>(null);
  // this press turned into a drag, so the click that ends it isn't a tap
  const moved = useRef(false);

  // Dragging toward a screen edge scrolls the page so an item can travel
  // across a board bigger than the screen (on a phone, it nearly always is).
  const drag = useRef<{ x0: number; y0: number; sx0: number; sy0: number; dx: number; dy: number; vx: number; vy: number; raf: number } | null>(null);

  const dragPos = (): Pos => {
    const d = drag.current!;
    return {
      x: Math.max(0, d.x0 + d.dx + window.scrollX - d.sx0),
      y: Math.max(0, d.y0 + d.dy + window.scrollY - d.sy0),
      scale: shown.scale,
      rotation: shown.rotation,
    };
  };

  const autoScroll = () => {
    const d = drag.current;
    if (!d || (!d.vx && !d.vy)) {
      if (d) d.raf = 0;
      return;
    }
    window.scrollBy(d.vx, d.vy);
    setLive(dragPos());
    d.raf = requestAnimationFrame(autoScroll);
  };

  const finish = (next: Pos) => {
    setDragging(false);
    setLive(null);
    onPlace(item.id, next);
  };

  const bind = useGesture(
    {
      onDrag: ({ first, last, pinching, movement: [dx, dy], xy: [px, py], event, cancel }) => {
        if (pinching) return;
        if (first) {
          // the grip and the buttons have their own jobs
          if ((event.target as Element).closest(".handle, button")) return cancel();
          drag.current = { x0: shown.x, y0: shown.y, sx0: window.scrollX, sy0: window.scrollY, dx: 0, dy: 0, vx: 0, vy: 0, raf: 0 };
          setDragging(true);
          navigator.vibrate?.(10); // a pickup tick, on Android
        }
        const d = drag.current;
        if (!d) return;
        d.dx = dx;
        d.dy = dy;
        if (!moved.current && Math.hypot(dx, dy) > 3) {
          moved.current = true;
          onLift(item.id);
          onSelect(item.id);
        }
        const keys = event.type.startsWith("key");
        const edge = keys ? -Infinity : 40; // arrow keys don't scroll the board
        const speed = 14;
        d.vx = px < edge ? -speed : px > window.innerWidth - edge ? speed : 0;
        d.vy = py < edge ? -speed : py > window.innerHeight - edge ? speed : 0;
        if ((d.vx || d.vy) && !d.raf) d.raf = requestAnimationFrame(autoScroll);

        if (last) {
          cancelAnimationFrame(d.raf);
          const next = dragPos();
          drag.current = null;
          if (moved.current) return finish(next);
          // held or pressed, but never moved
          setDragging(false);
          setLive(null);
        } else {
          setLive(dragPos());
        }
      },
      onPinch: ({ first, last, offset: [scale, angle] }) => {
        if (first) {
          if (drag.current) cancelAnimationFrame(drag.current.raf);
          drag.current = null;
          moved.current = true;
          onLift(item.id);
          onSelect(item.id);
          setDragging(false);
        }
        const next = { ...shown, scale, rotation: tilt(angle) };
        if (last) finish(next);
        else setLive(next);
      },
    },
    {
      enabled: editable,
      drag: {
        threshold: 0, // so a hold lifts the item before it moves
        // fingers hold to lift; a quick swipe scrolls the board instead
        preventScroll: 250,
        preventScrollAxis: "xy",
      },
      pinch: {
        scaleBounds: { min: MIN_SCALE, max: MAX_SCALE },
        from: () => [shown.scale, shown.rotation],
      },
    },
  );

  // the corner grip: drag away from the item's centre to grow, toward it to shrink
  const grip = useRef({ cx: 0, cy: 0, d0: 1, s0: 1 });
  const bindHandle = useDrag(
    ({ first, last, xy: [px, py] }) => {
      const g = grip.current;
      if (first) {
        const r = el.current!.getBoundingClientRect();
        g.cx = r.left + r.width / 2;
        g.cy = r.top + r.height / 2;
        g.s0 = shown.scale;
        g.d0 = Math.hypot(px - g.cx, py - g.cy) || 1;
        onLift(item.id);
        onSelect(item.id);
      }
      const scale = clamp((g.s0 * Math.hypot(px - g.cx, py - g.cy)) / g.d0, MIN_SCALE, MAX_SCALE);
      const next = { ...shown, scale };
      if (last) finish(next);
      else setLive(next);
    },
    { enabled: editable },
  );

  // Rotate about the centre. The shortest angular delta stays continuous
  // when the pointer crosses the left side of the item.
  const turn = useRef({ x: 0, y: 0, start: 0, initial: 0 });
  const bindTurn = useDrag(({ first, last, xy: [x, y], initial: [startX, startY] }) => {
    const t = turn.current;
    if (first) {
      const rect = el.current!.getBoundingClientRect();
      t.x = rect.left + rect.width / 2;
      t.y = rect.top + rect.height / 2;
      t.start = Math.atan2(startY - t.y, startX - t.x);
      t.initial = shown.rotation;
      moved.current = true;
      onLift(item.id);
      onSelect(item.id);
    }
    const delta = Math.atan2(y - t.y, x - t.x) - t.start;
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta)) * 180 / Math.PI;
    const next = { ...shown, rotation: tilt(t.initial + angle) };
    if (last) finish(next);
    else setLive(next);
  }, { enabled: editable, threshold: 3, pointer: { keys: false } });

  const className = cx("item", item.type, selected && "selected", dragging && "dragging");

  return (
    <div
      {...bind()}
      ref={node => {
        el.current = node;
        register(item.id, node);
      }}
      className={className}
      tabIndex={editable ? 0 : undefined}
      onPointerDownCapture={() => (moved.current = false)}
      onKeyDownCapture={e => {
        moved.current = false;
        if (!editable || e.repeat || e.target !== e.currentTarget) return;
        const act = { Enter: onEdit, Delete: onDelete, Backspace: onDelete }[e.key];
        if (!act) return;
        e.preventDefault();
        act(item.id);
      }}
      onClickCapture={e => {
        if (!moved.current) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      // a hold is for lifting it, not for the browser's own menu
      onContextMenu={e => editable && dragging && e.preventDefault()}
      style={{
        left: shown.x,
        top: shown.y,
        zIndex: item.z,
        // Scale from the saved corner, then rotate and lift around the centre.
        transform: `scale(${shown.scale}) translate(50%, 50%) rotate(${shown.rotation}deg) scale(var(--lift, 1)) translate(-50%, -50%)`,
      }}
      onClick={e => {
        if (!editable || (e.target as Element).closest("a, .handle, button")) return;
        onSelect(selected ? null : item.id);
      }}
      onDoubleClick={e => {
        if (editable && !(e.target as Element).closest("a, button")) onEdit?.(item.id);
      }}
    >
      <ItemBody item={item} onImageLoad={onImageLoad} />
      {editable && (
        <>
          <div {...bindHandle()} className="handle" aria-hidden="true" />
          <button
            {...bindTurn()}
            type="button"
            className="turn"
            aria-label={`rotate, ${shown.rotation} degrees. drag or use left and right arrows. press to straighten`}
            title="drag to rotate · click to straighten"
            onKeyDown={e => {
              e.stopPropagation();
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              finish({ ...shown, rotation: clamp(shown.rotation + (e.key === "ArrowLeft" ? -1 : 1), -45, 45) });
            }}
            onClick={() => finish({ ...shown, rotation: 0 })}
          >
            ↻
          </button>
          <button type="button" className="del" aria-label="remove from board" onClick={() => onDelete(item.id)}>
            ×
          </button>
          {onEdit && (
            <button type="button" className="edit" onClick={() => onEdit(item.id)}>
              edit
            </button>
          )}
        </>
      )}
    </div>
  );
}

function ItemBody({ item, onImageLoad }: { item: Item; onImageLoad: () => void }) {
  if (item.type === "image") {
    return (
      <>
        <img src={item.content} alt={item.caption ?? ""} draggable={false} onLoad={onImageLoad} onError={onImageLoad} />
        {item.caption && <div className="cap">{item.caption}</div>}
      </>
    );
  }
  if (item.type === "link") {
    return (
      <>
        {item.caption && <div className="cap">{item.caption}</div>}
        {isHttpUrl(item.content) ? (
          <Out href={item.content} draggable={false}>{item.content}</Out>
        ) : (
          <span>{item.content}</span>
        )}
      </>
    );
  }
  return <>{item.content}</>;
}
