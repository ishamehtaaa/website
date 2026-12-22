// Every status on the site is a little sun through its day, next to a plain
// word: before dawn (not started), sunrise (under way), noon (go now), behind
// a cloud (stuck or paused), rain (broken), sunset (finished, or time's
// nearly up). Each page decides which of its statuses is which time of day.
// Colours live in globals.css (.sun).
export type SunAt = "night" | "rise" | "noon" | "cloud" | "rain" | "set";

export function Status({ at, title, children }: { at: SunAt; title?: string; children: React.ReactNode }) {
  return (
    <span className="status" title={title}>
      <Sun at={at} />
      {children}
    </span>
  );
}

export function Sun({ at }: { at: SunAt }) {
  return (
    <svg className="sun" viewBox="0 0 20 20" aria-hidden="true">
      {DRAWINGS[at]}
    </svg>
  );
}

const CLOUD_RAYS = "M7.59 3.52L7.46 2.02M4.98 4.6L4.01 3.45M3.46 6.98L2.01 6.6M3.58 9.81L2.17 10.32M10.35 4.13L11.1 2.83";

const DRAWINGS: Record<SunAt, React.ReactNode> = {
  night: (
    <>
      <path className="s-ground" d="M2.5 14H17.5" />
      <path className="s-glow" d="M6.5 14A3.5 1.4 0 0 1 13.5 14Z" />
      <path className="s-moon" d="M14.11 3.52A2.5 2.5 0 1 0 16.79 6.73A2.1 2.1 0 0 1 14.11 3.52Z" />
      <path className="s-star" d="M6 4.6V7M4.8 5.8H7.2M9.6 2.6V4M8.9 3.3H10.3" />
    </>
  ),
  rise: (
    <>
      <path className="s-ground" d="M2.5 14H17.5" />
      <path className="s-sun" d="M5.6 14A4.4 4.4 0 0 1 14.4 14Z" />
      <path className="s-ray" d="M4.3 12.47L2.56 12.01M6.37 9.35L5.26 7.93M10 8.1V6.3M13.63 9.35L14.74 7.93M15.7 12.47L17.44 12.01" />
    </>
  ),
  noon: (
    <>
      <circle className="s-sun" cx="10" cy="10" r="3.8" />
      <path
        className="s-ray"
        d="M14.99 7.93L16.65 7.24M12.07 5.01L12.76 3.35M7.93 5.01L7.24 3.35M5.01 7.93L3.35 7.24M5.01 12.07L3.35 12.76M7.93 14.99L7.24 16.65M12.07 14.99L12.76 16.65M14.99 12.07L16.65 12.76"
      />
    </>
  ),
  cloud: (
    <>
      <path className="s-ray" d={CLOUD_RAYS} />
      <circle className="s-sun" cx="8" cy="8.2" r="3.6" />
      <path className="s-cloud" d="M5.6 16H15.2A2.5 2.5 0 0 0 15.2 11A3.3 3.3 0 0 0 8.8 10.2A2.9 2.9 0 0 0 5.6 16Z" />
    </>
  ),
  rain: (
    <>
      <path className="s-cloud" d="M5.2 11.5H14.8A2.5 2.5 0 0 0 14.8 6.5A3.3 3.3 0 0 0 8.4 5.7A2.9 2.9 0 0 0 5.2 11.5Z" />
      <path className="s-rain" d="M7.2 14L6.5 15.8M10.4 14L9.7 15.8M13.6 14L12.9 15.8M8.8 16.6L8.4 17.6M12 16.6L11.6 17.6" />
    </>
  ),
  set: (
    <>
      <path
        className="s-set"
        d="M4.82 10.1A6.2 6.2 0 0 1 15.18 10.1ZM4.39 10.85H15.61A6.2 6.2 0 0 1 15.99 11.9H4.01A6.2 6.2 0 0 1 4.39 10.85ZM3.84 12.8H16.16A6.2 6.2 0 0 1 16.2 13.5H3.8A6.2 6.2 0 0 1 3.84 12.8Z"
      />
      <path className="s-ground" d="M2.5 13.5H17.5" />
      <path className="s-water" d="M5.4 15.2H14.6" />
      <path className="s-water" d="M7 16.7H13" opacity="0.7" />
      <path className="s-water" d="M8.6 18.1H11.4" opacity="0.45" />
      <path className="s-bird" d="M12.6 4.4q.7-.7 1.4 0q.7-.7 1.4 0M9.4 2.8q.45-.45.9 0q.45-.45.9 0" />
    </>
  ),
};
