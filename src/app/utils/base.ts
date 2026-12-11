import "server-only";
import { requestHost, UTILS_HOST } from "@/server/hosts";

// utils.ishamehta.ca serves /utils/* at its root (see the host rewrites in
// next.config.ts). Links and login redirects use the path the visitor sees.
export async function utilsBase(): Promise<string> {
  return (await requestHost()) === UTILS_HOST ? "" : "/utils";
}
