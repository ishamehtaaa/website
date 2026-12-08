import { route } from "@/server/http";
import { countVisit } from "@/server/home";

// The home page calls this once per browser.
export const POST = route(() => Response.json({ visits: countVisit() }));
