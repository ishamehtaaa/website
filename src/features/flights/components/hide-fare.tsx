"use client";
import { useRouter } from "next/navigation";
import { attempt, flash } from "@/components/flash";
import { usePopover } from "@/lib/hooks";
import type { Country, Hidden } from "@/features/flights/server/flights";
import { hide, unhide } from "@/features/flights/lib/save-settings";
import { flagOf } from "@/features/flights/lib/hauls";

// "hide" beside a fare I didn't ask for: never suggest that place again, or
// anywhere in its country. The whole list is in settings, under hidden.
export function HideFare({ code, name, country }: { code: string; name: string; country: Country }) {
  const router = useRouter();
  const pop = usePopover();

  const run = (change: () => Promise<void>) =>
    attempt("couldn't save that", async () => {
      await change();
      router.refresh();
      return true;
    });

  async function pick(h: Hidden) {
    pop.close();
    if (await run(() => hide(h))) flash(`${h.name} is hidden`, { ms: 6000, action: { label: "undo", run: () => void run(() => unhide(h)) } });
  }

  return (
    <>
      <button type="button" className="textlink" aria-label={`hide ${name}`} {...pop.button}>
        hide
      </button>
      <div className="pop menu" {...pop.panel}>
        {/* an island can be its own country */}
        {name !== country.name && (
          <button type="button" onClick={() => pick({ kind: "place", code, name })}>
            just {name}
          </button>
        )}
        <button type="button" onClick={() => pick({ kind: "country", ...country })}>
          {flagOf(country.code)} all of {country.name}
        </button>
      </div>
    </>
  );
}
