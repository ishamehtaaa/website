"use client";
import { useArmed } from "@/lib/hooks";

// A delete (or anything as final): the first tap asks, the second does it. Left
// alone, it forgets the first tap after a few seconds.
export function ConfirmButton({
  label = "delete",
  ask = `${label}?`,
  disabled,
  onConfirm,
}: {
  label?: string;
  ask?: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [armed, setArmed, ready] = useArmed<true>();
  function tap() {
    if (!armed) return setArmed(true);
    if (!ready()) return;
    setArmed(null);
    onConfirm();
  }
  return (
    <button type="button" className={armed ? "btn del armed" : "btn del"} disabled={disabled} onClick={tap}>
      {armed ? ask : label}
    </button>
  );
}
