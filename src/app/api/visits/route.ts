import { route } from "@/server/http";
import { countVisit } from "@/features/front-page/server/front-page";

// The home page calls this once per browser.
export const POST = route(() => Response.json({ visits: countVisit() }));
