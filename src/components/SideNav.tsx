import { viewer } from "@/server/auth";
import { DEALS_HOST, requestHost, SITE, UTILS_HOST } from "@/server/hosts";
import { SideNavDrawer, type NavLink } from "./SideNavDrawer";

// The site menu, in the root layout so every page has it: the public pages
// for everyone, then deals and utils for me and friends (and money, just me),
// then log in / out.
// Each page opens it with the ☰ in its <TopBar />.
//
// On deals. and utils. that subdomain's own page is its root; every other link
// goes back to the main site.
export async function SideNav() {
  const [who, host] = await Promise.all([viewer(), requestHost()]);
  const sub = host === DEALS_HOST ? "deals" : host === UTILS_HOST ? "utils" : null;
  const link = (key: string, path: string): NavLink => ({
    key,
    path,
    href: sub === key ? "/" : sub ? `https://${SITE}${path}` : path,
  });

  const main = [link("home", "/"), link("scrapbook", "/scrapbook"), link("bookshelf", "/bookshelf"), link("thoughts", "/thoughts")];
  const more = who ? [link("deals", "/flights"), link("utils", "/utils"), link("recipes", "/recipes")] : [];
  if (who === "owner") more.push(link("money", "/money"));
  return <SideNavDrawer main={main} more={more} who={who} sub={sub} />;
}
