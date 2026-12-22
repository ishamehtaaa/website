import type { ProjectStatus } from "@/lib/types";

export type Stage = ProjectStatus | "draft";

// Where a post is in its day, drawn as a little sun: a draft is before dawn
// (moon, stars, a sliver of light), ongoing is sunrise, paused is behind a
// cloud, done is sunset. Colours live in thoughts.css (.sun-mark).
export function SunMark({ stage }: { stage: Stage }) {
  return (
    <svg className="sun-mark" viewBox="0 0 20 20" aria-hidden="true">
      {DRAWINGS[stage]}
    </svg>
  );
}

const DRAWINGS: Record<Stage, React.ReactNode> = {
  draft: (
    <>
      <path className="sm-ground" d="M2.5 14H17.5" />
      <path className="sm-glow" d="M6.5 14A3.5 1.4 0 0 1 13.5 14Z" />
      <circle className="sm-moon" cx="14.4" cy="6" r="2.5" />
      <circle className="sm-cut" cx="15.6" cy="5" r="2.1" />
      <path className="sm-star" d="M6 4.6V7M4.8 5.8H7.2M9.6 2.6V4M8.9 3.3H10.3" />
    </>
  ),
  ongoing: (
    <>
      <path className="sm-ground" d="M2.5 14H17.5" />
      <path className="sm-sun" d="M5.6 14A4.4 4.4 0 0 1 14.4 14Z" />
      <path
        className="sm-ray"
        d="M4.3 12.47L2.56 12.01M6.37 9.35L5.26 7.93M10 8.1V6.3M13.63 9.35L14.74 7.93M15.7 12.47L17.44 12.01"
      />
    </>
  ),
  paused: (
    <>
      <path
        className="sm-ray"
        d="M7.59 3.52L7.46 2.02M4.98 4.6L4.01 3.45M3.46 6.98L2.01 6.6M3.58 9.81L2.17 10.32M10.35 4.13L11.1 2.83"
      />
      <circle className="sm-sun" cx="8" cy="8.2" r="3.6" />
      <path className="sm-cloud" d="M5.6 16H15.2A2.5 2.5 0 0 0 15.2 11A3.3 3.3 0 0 0 8.8 10.2A2.9 2.9 0 0 0 5.6 16Z" />
    </>
  ),
  done: (
    <>
      <path className="sm-set" d="M3.8 13.5A6.2 6.2 0 0 1 16.2 13.5Z" />
      <rect className="sm-cut" x="3" y="10.1" width="14" height="0.75" />
      <rect className="sm-cut" x="3" y="11.9" width="14" height="0.9" />
      <path className="sm-ground" d="M2.5 13.5H17.5" />
      <path className="sm-water" d="M5.4 15.2H14.6" />
      <path className="sm-water" d="M7 16.7H13" opacity="0.7" />
      <path className="sm-water" d="M8.6 18.1H11.4" opacity="0.45" />
      <path className="sm-bird" d="M12.6 4.4q.7-.7 1.4 0q.7-.7 1.4 0M9.4 2.8q.45-.45.9 0q.45-.45.9 0" />
    </>
  ),
};
