import { ownerRoute } from "@/server/auth";
import { fileText } from "@/features/wiki/server/wikicheck";

// The words in a PDF or a .docx, to check as a document: POST the file itself.
// Answers with { text }, which the page shows before anything is paid for.
export const POST = ownerRoute(async req => Response.json({ text: await fileText(req) }));
