"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { flash } from "@/components/Flash";
import { api, errorMessage } from "@/lib/api";
import type { Interest } from "@/server/briefs";

const ALL: Interest[] = ["food", "outdoors", "neighbourhoods", "slow"];
const LABEL: Record<Interest, string> = {
  food: "food & drink",
  outdoors: "outdoors",
  neighbourhoods: "neighbourhoods",
  slow: "slow pace",
};

// What a place's brief leans towards, as toggles (mine to change: friends
// see them as they are), "start over", and a quiet refresh while a brief is
// being made so it appears without a reload. Opening a place without a plan
// asks for one (from here, not the page, so a link's prefetch never does).
export function BriefControls({
  trip,
  code,
  interests,
  owner,
  making,
  hasPlan,
}: {
  trip: string;
  code: string;
  interests: Interest[];
  owner: boolean;
  making: boolean;
  hasPlan: boolean;
}) {
  const router = useRouter();
  const [on, setOn] = useState(interests);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);

  useEffect(() => setOn(interests), [interests]);

  useEffect(() => {
    if (!making) return;
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [making, router]);

  const ask = owner && !hasPlan;
  useEffect(() => {
    if (!ask) return;
    api(`/api/flights/briefs/${code}`, { method: "POST", body: { trip } })
      .then(() => router.refresh())
      .catch(e => flash(errorMessage(e, "couldn't start a plan")));
  }, [ask, trip, code, router]);

  async function toggle(i: Interest) {
    const next = on.includes(i) ? on.filter(x => x !== i) : [...on, i];
    setOn(next);
    setBusy(true);
    try {
      await api(`/api/flights/briefs/${code}`, { method: "PUT", body: { interests: next } });
      flash("saved · re-plans in a minute");
      router.refresh();
    } catch (e) {
      setOn(on);
      flash(errorMessage(e, "couldn't save"));
    }
    setBusy(false);
  }

  async function redo() {
    if (!armed) return setArmed(true);
    setArmed(false);
    setBusy(true);
    try {
      await api(`/api/flights/briefs/${code}/redo`, { method: "POST" });
      flash("starting over · takes a few minutes");
      router.refresh();
    } catch (e) {
      flash(errorMessage(e, "couldn't start over"));
    }
    setBusy(false);
  }

  return (
    <div className="b-controls">
      <div className="b-likes" role="group" aria-label="what this brief leans towards">
        {ALL.map(i => (
          <button
            key={i}
            type="button"
            className={on.includes(i) ? "like on" : "like"}
            aria-pressed={on.includes(i)}
            disabled={!owner || busy}
            onClick={() => toggle(i)}
          >
            {LABEL[i]}
          </button>
        ))}
      </div>
      {owner && (
        <button type="button" className={armed ? "b-redo armed" : "b-redo"} disabled={busy || making} onClick={redo}>
          {armed ? "start over? uses new searches" : "start over"}
        </button>
      )}
    </div>
  );
}
