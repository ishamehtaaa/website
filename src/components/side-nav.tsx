import { viewer } from "@/server/auth";
import { appKeys, apps, canAccess, SITE } from "@/lib/site";
import { requestHost } from "@/server/hosts";
import { SideNavDrawer, type NavLink } from "./side-nav-drawer";

// The site menu, in the root layout so every page has it: the public pages
// for everyone, then the ones for me and friends (and money, just me), then log in / out.
// Each page opens it with the ☰ in its <TopBar />.
//
// On deals., utils. and wiki. that subdomain's own page is its root; every
// other link goes back to the main site.
export async function SideNav() {
  const [who, host] = await Promise.all([viewer(), requestHost()]);
  const sub = appKeys.find(key => apps[key].host === host) ?? null;
  const link = (key: string, path: string): NavLink => ({
    key,
    path,
    href: sub === key ? "/" : sub ? `https://${SITE}${path}` : path,
  });

  const main = [link("home", "/"), link("scrapbook", "/scrapbook"), link("bookshelf", "/bookshelf"), link("thoughts", "/thoughts"), link("projects", "/projects")];
  const more = appKeys.filter(key => canAccess(who, apps[key].need)).map(key => link(key, apps[key].path));
  return <SideNavDrawer main={main} more={more} who={who} sub={sub} />;
}
