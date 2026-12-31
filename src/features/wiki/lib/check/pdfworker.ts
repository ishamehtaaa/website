import { parentPort, workerData } from "node:worker_threads";
import { extractText, getDocumentProxy, getMeta } from "unpdf";

// The PDF reader's own thread. pdf.ts starts it, and stops it if it takes too
// long or too much memory. The bytes come wrapped in an object because Turbopack
// spreads workerData, which would turn a bare array into something else.
const pdf = await getDocumentProxy((workerData as { body: Uint8Array }).body);
const { text } = await extractText(pdf, { mergePages: false });
const title = await getMeta(pdf).then(m => String(m.info?.Title ?? ""), () => "");
parentPort?.postMessage({ pages: text.map(tidy), title });

// A PDF has lines, not paragraphs. Joins them, and words split over two lines.
// A line that ends a sentence well short of the others ends a paragraph. It's
// done in here because a page can have a million lines.
function tidy(page: string): string {
  const lines = page.split("\n").map(l => l.replace(/[^\S\n]+/g, " ").trim());
  const widths = lines.map(l => l.length).filter(n => n > 20).sort((a, b) => a - b);
  const usual = widths[widths.length >> 1] ?? 0;
  let out = "";
  lines.forEach((line, i) => {
    if (!line) out = out.trimEnd() + "\n";
    else if (/\p{Ll}-$/u.test(line) && /^\p{Ll}/u.test(lines[i + 1] ?? "")) out += line.slice(0, -1);
    else out += line + (/[.!?:”"]$/.test(line) && line.length < usual * 0.75 ? "\n" : " ");
  });
  return out.replace(/\n\s*\n+/g, "\n").trim();
}
