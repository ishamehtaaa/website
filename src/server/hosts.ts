import "server-only";
import { headers } from "next/headers";

// The site and the subdomains the same app serves at their own root (see the
// host rewrites in next.config.ts).
export const SITE = "ishamehta.ca";
export const DEALS_HOST = `deals.${SITE}`;
export const UTILS_HOST = `utils.${SITE}`;

export async function requestHost(): Promise<string> {
  return (await headers()).get("host")?.split(":")[0] ?? "";
}
