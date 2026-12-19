import "server-only";
import { headers } from "next/headers";
import { SITE } from "@/lib/site";

// The site and the subdomains the same app serves at their own root (see the
// host rewrites in next.config.ts).
export { SITE };
export const DEALS_HOST = `deals.${SITE}`;
export const UTILS_HOST = `utils.${SITE}`;
export const WIKI_HOST = `wiki.${SITE}`;

export const hostOf = (h: Headers) => h.get("host")?.split(":")[0] ?? "";
export const requestHost = async () => hostOf(await headers());

// utils.ishamehta.ca serves /utils/* at its root, so links and log-in
// redirects there use the path the visitor sees.
export const utilsBase = async () => ((await requestHost()) === UTILS_HOST ? "" : "/utils");
