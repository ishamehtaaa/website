import type { Haul } from "@/features/flights/server/flights";

// How far a place is, as a boat that would get you there: a wooden rowboat for
// short haul, a sailboat for medium, a cruise ship for long. All three sit on
// the same foam line, and sail past on the home page (shore.tsx). Always next to
// the word, so it's hidden from screen readers.
export function HaulIcon({ haul }: { haul: Haul }) {
  return (
    <svg className="haul" viewBox="0 0 24 20" aria-hidden="true">
      {DRAWINGS[haul]}
      <path className="h-foam" d="M2 17.4Q4.5 15.4 7 17.4T12 17.4T17 17.4T22 17.4" />
    </svg>
  );
}

const DRAWINGS: Record<Haul, React.ReactNode> = {
  short: (
    <>
      <path className="h-oar" d="M16.6 3.4L8.8 13" />
      <path className="h-blade" d="M18.9 .8C20 1.7 19.4 3.4 17.4 5L15.8 3.7C16.8 1.4 18 .1 18.9 .8Z" />
      <path className="h-wood" d="M1.6 8.6C4.4 10.2 7.8 10.8 12 10.8C16.2 10.8 19.6 10.2 22.4 8.6C21.6 12.6 19.8 15.6 17.4 17H6.6C4.2 15.6 2.4 12.6 1.6 8.6Z" />
      <path className="h-plank" d="M3.4 12.1C6 13.1 8.8 13.4 12 13.4C15.2 13.4 18 13.1 20.6 12.1" />
    </>
  ),
  medium: (
    <>
      <path className="h-sail" d="M12.6 1.6C16.4 4.2 18.6 7.6 19 11.4H12.6Z" />
      <path className="h-jib" d="M11 3.6V11.4H5.4C6.4 8.2 8.4 5.6 11 3.6Z" />
      <path className="h-hull" d="M3.8 12.8H20.2C19.6 15 18.4 16.4 16.8 17H7.2C5.6 16.4 4.4 15 3.8 12.8Z" />
    </>
  ),
  long: (
    <>
      <path className="h-funnel" d="M13.4 1H16.6L16 4.2H12.8Z" />
      <path className="h-cabin" d="M7.4 4H17.4V7.4H7.4ZM4.8 7.4H19.6V11H4.8Z" />
      <path className="h-window" d="M9.4 5.7H9.5M12.4 5.7H12.5M15.4 5.7H15.5M7 9.2H7.1M10.4 9.2H10.5M13.8 9.2H13.9M17.2 9.2H17.3" />
      <path className="h-ship" d="M1 10.8H23C22.2 13.8 21 16 19.4 17H5.2C3 16 1.6 13.8 1 10.8Z" />
      <path className="h-line" d="M2.6 13H21.4" />
    </>
  ),
};
