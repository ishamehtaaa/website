"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Out } from "@/components/out";
import type { Place } from "@/features/homes/lib/trips";
import type { HomeView } from "@/features/homes/server/homes";
import { Marks, type Change } from "./homes";
import { canReach, GetInTouch } from "./contact";
import { Facts, MoveIn, RentGap } from "./facts";
import { PostingSays, TripTable, WorthChecking } from "./places";
import { NOTES, type SheetNotes } from "@/features/homes/lib/sheet";
import { dollars, googleMap, rentOf, rooms } from "@/features/homes/lib/say";

// said where you get in touch, until it's crossed off
const IN_TOUCH: (keyof SheetNotes)[] = ["status", "who", "viewing", "contact", "phone", "email"];

// Craigslist swaps numbers and emails in a posting for "show contact info", and
// only gives them to someone pressing it there. So here it goes to the posting.
function withContactLink({ about, links }: HomeView) {
  const url = links.find(l => l.name === "craigslist")?.url;
  if (!url) return about;
  return about.split(/(show contact info)/i).map((part, i) =>
    i % 2 ? (
      <Out key={i} className="textlink" href={url}>
        {part} on craigslist
      </Out>
    ) : (
      part
    ),
  );
}

// One home, over the list: every photo, everything the posting says, and
// where to go from there. A native <dialog>, the whole screen on a phone. The
// list stays put underneath.
export function HomeDetail({
  home: h,
  places,
  near,
  moveIn,
  today,
  spot,
  hasPrev,
  hasNext,
  onStep,
  onClose,
  onMap,
  sheet,
  owner,
  onMark,
  onShare,
}: {
  home: HomeView;
  places: Place[]; // where people need to get to
  near: string; // the middle of the search
  moveIn: string | null;
  today: string;
  spot: string | null; // "3 of 10"
  hasPrev: boolean;
  hasNext: boolean;
  onStep: ((by: 1 | -1) => void) | null;
  onClose: () => void;
  onMap: () => void;
  sheet: string | null; // the link to the rental sheet
  owner: boolean;
  onMark: (to: Change) => void;
  onShare: () => void;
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
    if (strip.current) strip.current.scrollLeft = 0;
  }, [h.id]);

  const turn = (by: number) => strip.current?.scrollBy({ left: by * strip.current.clientWidth, behavior: "smooth" });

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
          {h.photos.length > 0 && <div className="hm-gallery">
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
          </div>}

          <div className="hm-detail-text">
            <div className="hm-detail-top">
              <div>
                <p className="hm-price">
                  {rentOf(h)} <RentGap home={h} /> {(h.gone || h.isNew) && <span className="tag">{h.gone ? "no longer listed" : "new"}</span>}
                </p>
                <p className="hm-rooms">{rooms({ ...h, sqft: null })}</p>
                <Facts home={h} />
              </div>
              <MoveIn home={h} today={today} />
            </div>
            <Marks home={h} owner={owner} onMark={onMark} />

            <WorthChecking home={h} />
            <TripTable home={h} places={places} />

            {canReach(h) && <GetInTouch home={h} moveIn={moveIn} today={today} />}

            <div className="hm-links">
              {h.links.map((l, i) => {
                const same = h.links.filter(o => o.name === l.name);
                return (
                  <Out key={l.url} className={i ? "btn" : "btn primary"} href={l.url}>
                    see it on {l.name}
                    {l.price !== null && l.price !== h.price && `, ${dollars(l.price)}`}
                    {same.length > 1 && ` (${same.indexOf(l) + 1})`}
                  </Out>
                );
              })}
              <button type="button" className="btn" onClick={onShare}>
                share
              </button>
            </div>

            {h.sheet && (
              <section>
                <h2 className="shead">from the sheet</h2>
                <dl className="hm-notes">
                  {(Object.keys(NOTES) as (keyof SheetNotes)[]).map(
                    k =>
                      h.sheet![k] &&
                      (h.passed || !IN_TOUCH.includes(k)) && (
                        <div key={k}>
                          <dt>{NOTES[k]}</dt>
                          <dd>{h.sheet![k]}</dd>
                        </div>
                      ),
                  )}
                </dl>
                {sheet && (
                  <Out className="textlink" href={sheet}>
                    change it in the sheet
                  </Out>
                )}
              </section>
            )}

            <section>
              <h2 className="shead">where</h2>
              <p>
                <b>{h.hood}</b>, {h.km < 0.3 ? `right by ${near}` : `${h.km.toFixed(1)} km ${h.way} of ${near}`}
              </p>
              {h.address && <p>{h.address}</p>}
              {h.rough && <p className="hint">approximate</p>}
              <div className="hm-links">
                <button type="button" className="btn" onClick={onMap}>
                  show on the map
                </button>
                <Out className="btn" href={googleMap(h)}>
                  google maps
                </Out>
              </div>
            </section>

            <PostingSays home={h} />

            {h.about && (
              <section>
                <h2 className="shead">the posting</h2>
                <p className="hm-posting-title">{h.title}</p>
                <p className="hm-about">{withContactLink(h)}</p>
              </section>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
