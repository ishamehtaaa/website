"use client";
import { memo, useRef, useState } from "react";
import { useDrag, useGesture } from "@use-gesture/react";
import { MAX_SCALE, MIN_SCALE, type Item } from "@/lib/types";
import { isHttpUrl } from "@/lib/url";

export type Pos = { x: number; y: number; scale: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// One thing on the board. While it's being moved or resized its position lives
// here, so only this item re-renders on each frame; the board hears about it
// once, on release (onPlace).
//
//   mouse: drag to move, drag the corner grip to resize, double-click to remove
//   touch: hold then drag to move (a plain swipe scrolls the board), pinch or
//          the grip to resize
//   tap/click: select, which shows the grip and the × button
export const ItemView = memo(function ItemView({
  item,
  pos,
  z,
  editable,
  selected,
  register,
  onSelect,
  onLift,
  onPlace,
  onDelete,
  onImageLoad,
}: {
  item: Item;
  pos: Pos;
  z: number;
  editable: boolean;
  selected: boolean;
  register: (id: number, el: HTMLDivElement | null) => void;
  onSelect: (id: number | null) => void;
  onLift: (id: number) => void;
  onPlace: (id: number, pos: Pos) => void;
  onDelete: (id: number) => void;
  onImageLoad: () => void;
}) {
  const [live, setLive] = useState<Pos | null>(null);
  const [dragging, setDragging] = useState(false);
  const shown = live ?? pos;
  const el = useRef<HTMLDivElement | null>(null);
  // a mouse drag ends in a click; that click mustn't also toggle selection
  const justMoved = useRef(false);

  // Dragging toward a screen edge scrolls the page so an item can travel
  // across a board bigger than the screen (on a phone, it nearly always is).
  const drag = useRef<{ x0: number; y0: number; sx0: number; sy0: number; dx: number; dy: number; vx: number; vy: number; raf: number } | null>(null);

  const dragPos = (): Pos => {
    const d = drag.current!;
    return {
      x: Math.max(0, d.x0 + d.dx + window.scrollX - d.sx0),
      y: Math.max(0, d.y0 + d.dy + window.scrollY - d.sy0),
      scale: shown.scale,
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
    justMoved.current = true;
    setDragging(false);
    setLive(null);
    onPlace(item.id, next);
  };

  const bind = useGesture(
    {
      onDrag: ({ first, last, tap, pinching, movement: [dx, dy], xy: [px, py], event, cancel }) => {
        if (tap) return;
        if (first) {
          // links stay clickable; the grip and × have their own jobs
          if (pinching || (event.target as Element).closest("a, .handle, .del")) return cancel();
          drag.current = { x0: shown.x, y0: shown.y, sx0: window.scrollX, sy0: window.scrollY, dx: 0, dy: 0, vx: 0, vy: 0, raf: 0 };
          setDragging(true);
          onLift(item.id);
          onSelect(item.id);
          navigator.vibrate?.(10); // a pickup tick, on Android
        }
        const d = drag.current;
        if (!d) return;
        d.dx = dx;
        d.dy = dy;
        const edge = 40;
        const speed = 14;
        d.vx = px < edge ? -speed : px > window.innerWidth - edge ? speed : 0;
        d.vy = py < edge ? -speed : py > window.innerHeight - edge ? speed : 0;
        if ((d.vx || d.vy) && !d.raf) d.raf = requestAnimationFrame(autoScroll);

        if (last) {
          cancelAnimationFrame(d.raf);
          const next = dragPos();
          drag.current = null;
          finish(next);
        } else {
          setLive(dragPos());
        }
      },
      onPinch: ({ first, last, offset: [scale] }) => {
        if (first) onLift(item.id);
        const next = { x: shown.x, y: shown.y, scale };
        if (last) finish(next);
        else setLive(next);
      },
    },
    {
      enabled: editable,
      drag: {
        filterTaps: true,
        // fingers hold to lift; a quick swipe scrolls the board instead
        preventScroll: 250,
        preventScrollAxis: "xy",
      },
      pinch: {
        scaleBounds: { min: MIN_SCALE, max: MAX_SCALE },
        from: () => [shown.scale, 0],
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
      }
      const scale = clamp((g.s0 * Math.hypot(px - g.cx, py - g.cy)) / g.d0, MIN_SCALE, MAX_SCALE);
      const next = { x: shown.x, y: shown.y, scale };
      if (last) finish(next);
      else setLive(next);
    },
    { enabled: editable },
  );

  const className = ["item", item.type, selected && "selected", dragging && "dragging"].filter(Boolean).join(" ");

  return (
    <div
      {...bind()}
      ref={node => {
        el.current = node;
        register(item.id, node);
      }}
      className={className}
      style={{
        left: shown.x,
        top: shown.y,
        zIndex: z,
        // the trailing scale(var(--lift)) lets CSS "pick up" a dragging item
        transform: `rotate(${item.rotation}deg) scale(${shown.scale}) scale(var(--lift, 1))`,
      }}
      onClick={e => {
        if (!editable || (e.target as Element).closest("a, .handle, .del")) return;
        if (justMoved.current) {
          justMoved.current = false;
          return;
        }
        onSelect(selected ? null : item.id);
      }}
      onDoubleClick={e => {
        if (editable && !(e.target as Element).closest("a")) onDelete(item.id);
      }}
    >
      <ItemBody item={item} onImageLoad={onImageLoad} />
      {editable && (
        <>
          <div {...bindHandle()} className="handle" aria-hidden="true" />
          <button type="button" className="del" aria-label="remove from board" onClick={() => onDelete(item.id)}>
            ×
          </button>
        </>
      )}
    </div>
  );
});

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
          <a href={item.content} target="_blank" rel="noopener noreferrer">
            {item.content}
          </a>
        ) : (
          <span>{item.content}</span>
        )}
      </>
    );
  }
  return <>{item.content}</>;
}
