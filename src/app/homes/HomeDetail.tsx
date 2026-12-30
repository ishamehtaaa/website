"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Out } from "@/components/Out";
import { FEATURE_NAMES } from "@/homes/types";
import type { HomeView } from "@/server/homes";
import { Marks } from "./Homes";
import { Scores, ScoreHouse, type Counts } from "./Scores";
import { dollars, freeOn, googleMap, rooms } from "./say";

// One home, over the list: every photo, everything the posting says, and
// where to go from there. A native <dialog>, the whole screen on a phone. The
// list stays put underneath.
export function HomeDetail({
  home: h,
  place,
  today,
  counts,
  spot,
  hasPrev,
  hasNext,
  onStep,
  onClose,
  onMap,
  onMark,
}: {
  home: HomeView;
  place: string;
  today: string;
  counts: Counts;
  spot: string | null; // "3 of 10"
  hasPrev: boolean;
  hasNext: boolean;
  onStep: ((by: 1 | -1) => void) | null;
  onClose: () => void;
  onMap: () => void;
  onMark: ((to: HomeView["mark"]) => void) | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [photo, setPhoto] = useState(0);

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close(); // gives focus back to the card
  }, []);

  // the next home starts at its top and first photo
  useEffect(() => {
    dialog.current!.querySelector(".hm-detail-body")!.scrollTop = 0;
    strip.current!.scrollLeft = 0;
  }, [h.id]);

  const turn = (by: number) => strip.current!.scrollBy({ left: by * strip.current!.clientWidth, behavior: "smooth" });

  return (
    <dialog
      ref={dialog}
      className="hm-detail"
      aria-label={h.title}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => e.target === e.currentTarget && onClose()}
      onKeyDown={e => {
        if (e.key === "ArrowRight") turn(1);
        if (e.key === "ArrowLeft") turn(-1);
      }}
    >
      <div className="hm-detail-in">
        <div className="hm-detail-bar">
          <button type="button" className="chip" onClick={onClose}>
            back to list
          </button>
          {onStep && (
            <span className="hm-step">
              <button type="button" className="chip" disabled={!hasPrev} aria-label="previous home" onClick={() => onStep(-1)}>
                ←
              </button>
              <span className="meta">{spot}</span>
              <button type="button" className="chip" disabled={!hasNext} aria-label="next home" onClick={() => onStep(1)}>
                →
              </button>
            </span>
          )}
        </div>

        <div className="hm-detail-body">
          <div className="hm-gallery">
            <div
              className="hm-strip"
              ref={strip}
              tabIndex={0}
              role="group"
              aria-label="photos"
              onScroll={e => setPhoto(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
            >
              {h.photos.map((src, i) => (
                <img key={src} src={src} alt={`photo ${i + 1}`} loading={i < 2 ? "eager" : "lazy"} referrerPolicy="no-referrer" />
              ))}
            </div>
            <span className="hm-count">
              {photo + 1} of {h.photos.length}
            </span>
            {photo > 0 && (
              <button type="button" className="hm-turn prev" aria-label="previous photo" onClick={() => turn(-1)}>
                ‹
              </button>
            )}
            {photo < h.photos.length - 1 && (
              <button type="button" className="hm-turn next" aria-label="next photo" onClick={() => turn(1)}>
                ›
              </button>
            )}
          </div>

          <div className="hm-detail-text">
            <div className="hm-detail-top">
              <div>
                <p className="hm-price">
                  {dollars(h.price)} {(h.gone || h.isNew) && <span className="tag">{h.gone ? "no longer listed" : "new"}</span>}
                </p>
                <p className="hm-rooms">{rooms(h)}</p>
                <p>{freeOn(h, today)}</p>
              </div>
              {onMark && <Marks home={h} onMark={onMark} />}
            </div>

            <div className="hm-links">
              {h.links.map((l, i) => {
                const same = h.links.filter(o => o.source === l.source);
                return (
                  <Out key={l.url} className={i ? "btn" : "btn primary"} href={l.url}>
                    see it on {l.source}
                    {l.price !== null && l.price !== h.price && `, ${dollars(l.price)}`}
                    {same.length > 1 && ` (${same.indexOf(l) + 1})`}
                  </Out>
                );
              })}
            </div>

            <section>
              <h2 className="shead">where</h2>
              <p>
                <b>{h.hood}</b>, {h.km < 0.3 ? `right by ${place}` : `${h.km.toFixed(1)} km ${h.way} of ${place}`}
              </p>
              {h.address && <p>{h.address}</p>}
              {h.rough && <p className="hint">the pin is only good to about a kilometre</p>}
              <div className="hm-links">
                <button type="button" className="btn" onClick={onMap}>
                  show on the map
                </button>
                <Out className="btn" href={googleMap(h)}>
                  google maps
                </Out>
              </div>
            </section>

            <section>
              <h2 className="shead">its score</h2>
              <div className="hm-scored">
                <ScoreHouse home={h} />
                <Scores home={h} counts={counts} />
              </div>
            </section>

            {h.features.length > 0 && (
              <section>
                <h2 className="shead">what it has</h2>
                <p>{h.features.map(f => FEATURE_NAMES[f]).join(", ")}</p>
              </section>
            )}

            <section>
              <h2 className="shead">the posting</h2>
              <p className="hm-posting-title">{h.title}</p>
              {h.about && <p className="hm-about">{h.about}</p>}
            </section>
          </div>
        </div>
      </div>
    </dialog>
  );
}
