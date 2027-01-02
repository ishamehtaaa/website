"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { DateInput } from "@/components/date-input";
import { attempt } from "@/components/flash";
import { Field, Modal } from "@/components/modal";
import { errorMessage } from "@/lib/api";
import { daysBetween } from "@/lib/dates";
import { changeTrip } from "@/features/flights/lib/save-settings";
import { marksFor, type PtoYear } from "@/features/flights/lib/timeoff";
import { useTripPanel } from "./trip-edit";

type Booking = { trip: string; code: string; name: string; depart: string; return_on: string };

// "booked it" on one of a trip's places: says which days the flights are, and
// the trip becomes that place on those days. No more prices, and only this
// place gets a plan. `trip` is the day the trip leaves now.
export function BookedIt(b: Booking) {
  const { loaded, open, close } = useTripPanel();
  return (
    <>
      <button type="button" className="btn" onClick={open}>
        booked it
      </button>
      {loaded && <BookedPanel {...b} years={loaded.years} onClose={close} />}
    </>
  );
}

function BookedPanel({ trip, code, name, years, onClose, ...picked }: Booking & { years: PtoYear[]; onClose: () => void }) {
  const router = useRouter();
  const [depart, setDepart] = useState(picked.depart);
  const [return_on, setReturn] = useState(picked.return_on);
  const [error, setError] = useState("");

  async function submit() {
    const nights = daysBetween(depart, return_on);
    if (!(nights >= 1 && nights <= 60)) return setError("a trip is 1 to 60 nights");
    try {
      await changeTrip(
        trip,
        w => ({ ...w, depart, return_on, ...marksFor(years, depart, return_on, w), booked: code }),
        [],
        `booked, ${name} it is`,
      );
    } catch (e) {
      return setError(errorMessage(e, "couldn't save"));
    }
    // the trip goes by the day it leaves: keep it open (open-on-hash.tsx)
    history.replaceState(null, "", `#w-${depart}`);
    router.refresh();
    onClose();
  }

  return (
    <Modal title={`booked ${name}`} okLabel="booked" onSubmit={submit} onCancel={onClose}>
      <div className="tdates">
        <Field label="leave">
          <DateInput value={depart} onChange={e => e.target.value && setDepart(e.target.value)} />
        </Field>
        <Field label="come home">
          <DateInput value={return_on} onChange={e => e.target.value && setReturn(e.target.value)} />
        </Field>
      </div>
      {error && <p className="err">{error}</p>}
    </Modal>
  );
}

// The way back: the trip's other places return, on the dates it has now.
export function NotBooked({ trip }: { trip: string }) {
  const router = useRouter();
  return (
    <ConfirmButton
      label="not booked"
      ask="look for flights again?"
      onConfirm={() =>
        attempt("couldn't save", async () => {
          await changeTrip(trip, w => ({ ...w, booked: null }));
          router.refresh();
        })
      }
    />
  );
}
