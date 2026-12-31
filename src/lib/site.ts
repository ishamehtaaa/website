// The site's domain, for server and browser code alike.
export const SITE = "ishamehta.ca";

// Menu order, minimum access and optional root aliases for the unlisted apps.
// Settings and editors still require the owner independently.
export const apps = {
  deals: { path: "/flights", need: "friend", host: `deals.${SITE}` },
  utils: { path: "/utils", need: "friend", host: `utils.${SITE}` },
  recipes: { path: "/recipes", need: "friend", host: null },
  homes: { path: "/homes", need: "friend", host: null },
  wiki: { path: "/wiki", need: "friend", host: `wiki.${SITE}` },
  money: { path: "/money", need: "owner", host: null },
} as const;

export type App = keyof typeof apps;
export type Role = (typeof apps)[App]["need"];
export const appKeys = Object.keys(apps) as App[];

export function canAccess(who: Role | null, need: Role): boolean {
  return who === "owner" || who === need;
}

export const loginPath = (here: string) => `/login?next=${encodeURIComponent(here)}`;
