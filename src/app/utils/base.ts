import "server-only";
import { headers } from "next/headers";

// utils.ishamehta.ca serves /utils/* at its root (see the host rewrites in
// next.config.ts). Links and login redirects use the path the visitor sees.
export const UTILS_HOST = "utils.ishamehta.ca";

export async function utilsBase(): Promise<string> {
  const host = (await headers()).get("host")?.split(":")[0];
  return host === UTILS_HOST ? "" : "/utils";
}
