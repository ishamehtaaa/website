import { viewer } from "@/server/auth";
import { DEALS_HOST, requestHost, SITE, UTILS_HOST } from "@/server/hosts";
import { SideNavDrawer, type NavLink } from "./SideNavDrawer";

// The site menu, in the root layout so every page has it: the public pages
// for everyone, then deals and utils for me and friends. Each page opens it
// with <MenuButton />.
//
// On deals. and utils. that subdomain's own page is its root; every other link
// goes back to the main site, where the owner login lives.
export async function SideNav() {
  const [who, host] = await Promise.all([viewer(), requestHost()]);
  const sub = host === DEALS_HOST ? "deals" : host === UTILS_HOST ? "utils" : null;
  const at = (key: string, path: string) => (sub === key ? "/" : sub ? `https://${SITE}${path}` : path);

  const link = (key: string, label: string, path: string): NavLink => ({ key, label, path, href: at(key, path) });
  const main = [link("home", "home", "/"), link("scrapbook", "scrapbook", "/scrapbook"), link("bookshelf", "bookshelf", "/bookshelf")];
  const more = who ? [link("deals", "deals", "/flights"), link("utils", "utils", "/utils")] : [];

  return <SideNavDrawer main={main} more={more} who={who} sub={sub} />;
}
