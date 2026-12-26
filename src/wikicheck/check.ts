import { answer, FIRST, question, SCHEMA, SECOND, type Answer, type Shown } from "./judge.ts";
import { findQuote, passages } from "./passages.ts";
import { NoAnswer, type Ask, type Claim, type Finding, type Open, type Opened, type Reading } from "./types.ts";

// The checker, shared by the /wiki page, the sweep and the evals, so what's
// measured is what runs. No fs, no DOM, no Next: opening a source and asking
// Claude are passed in.

const FIRST_LOOK = 14_000; // characters of each claim's sources, a few pages
const SECOND_LOOK = 120_000;
const AT_ONCE = 6;

const SEVERITY = { supported: 0, partly: 1, "not supported": 2, contradicted: 3 } as const;

type Got = { source: Claim["sources"][number]; opened: Opened };

export async function checkClaim(subject: string, claim: Claim, { open, ask }: { open: Open; ask: Ask }): Promise<Finding> {
  const got: Got[] = await Promise.all(claim.sources.map(async source => ({ source, opened: await open(source) })));
  const sources = got.map(({ source, opened }) => ({
    id: source.id,
    opened: opened.ok,
    ...(opened.ok ? { url: opened.url, ...(opened.partial && { partial: true }) } : { url: source.urls[0], why: opened.why }),
  }));
  const readable = got.filter((g): g is Got & { opened: Opened & { ok: true } } => g.opened.ok);
  const cant = (reason: string): Finding => ({ claim, verdict: "can't open", reason, sources });
  if (!readable.length) return cant(whyNot(got));

  const look = async (system: string, budget: number, doubt?: Answer) => {
    const each = Math.floor(budget / readable.length);
    const shown: Shown[] = readable.map(({ source, opened }) => ({ source, opened, ...passages(opened.text, claim.text, claim.context, each) }));
    const said = answer(await ask(system, question(subject, claim, shown, doubt), SCHEMA));
    // a quote that isn't in the source is worth nothing
    const order = [readable[said.source - 1], ...readable].filter(Boolean);
    for (const { opened } of order) {
      const quote = findQuote(opened.text, said.quote);
      if (quote) return { ...said, quote, url: opened.url };
    }
    return { ...said, quote: "", url: undefined };
  };

  let said: Awaited<ReturnType<typeof look>>;
  try {
    said = await look(FIRST, FIRST_LOOK);
    // Backed, but by words that aren't there: look again. So does any doubt.
    if (said.verdict !== "supported" || !said.quote) {
      const again = await look(SECOND, SECOND_LOOK, said);
      // the kinder of the two
      if (said.verdict === "supported" || SEVERITY[again.verdict] <= SEVERITY[said.verdict]) said = again;
    }
  } catch (err) {
    if (err instanceof NoAnswer) return cant("Claude had no answer for this one.");
    throw err;
  }
  const finding = (verdict: Finding["verdict"]): Finding => ({
    claim,
    verdict,
    ...(verdict !== "supported" && said.problem && { problem: said.problem }),
    ...(said.quote && { quote: said.quote, quoteUrl: said.url }),
    reason: said.reason,
    sources,
  });
  if (said.verdict === "supported" && !said.quote) return cant("Claude thinks it’s backed, but couldn’t point to the words.");
  if (said.verdict === "contradicted" && !said.quote) said.verdict = "not supported";
  // a page that only partly opened may be another page at the same address
  if (said.verdict === "contradicted" && !got.some(g => g.opened.ok && g.opened.partial && g.opened.url === said.url)) return finding("contradicted");
  // The next sentence's citation may never have been meant for this one.
  if (said.verdict !== "supported" && claim.inherited) return finding("no citation");
  // What wasn't read could be what backs it.
  if (said.verdict !== "supported" && said.unseen) return cant(`It may rest on ${said.unseen}, which can’t be read here.`);
  if (said.verdict !== "supported" && got.some(g => !g.opened.ok || g.opened.partial)) {
    return { ...cant(`The part that could be read doesn’t settle it. ${whyNot(got)}`), ...(said.quote && { quote: said.quote, quoteUrl: said.url }) };
  }
  return finding(said.verdict);
}

const WHY = {
  paywall: "it’s behind a paywall",
  gone: "the page is gone",
  blocked: "the site refused",
  book: "it’s a book with no link",
  "no link": "the citation has no link",
  "too big": "the file is too big",
  unreadable: "its text couldn’t be read",
};
function whyNot(got: Got[]): string {
  const reasons = [...new Set(got.flatMap(g => (!g.opened.ok ? [WHY[g.opened.why]] : g.opened.partial ? ["only part of it is open to read"] : [])))];
  const s = reasons.join(", and ");
  return s ? s[0].toUpperCase() + s.slice(1) + "." : "";
}

// Every claim, a few at a time, each as soon as it's done. Stops, and stops
// paying, when `signal` fires.
export async function* checkAll(reading: Reading, { open, ask, signal }: { open: Open; ask: Ask; signal?: AbortSignal }): AsyncGenerator<Finding> {
  // One article cites the same page many times: open it once, and let go of its
  // text after the last claim that needs it.
  const uses = new Map<string, number>();
  for (const s of reading.claims.flatMap(c => c.sources)) uses.set(s.id, (uses.get(s.id) ?? 0) + 1);
  const opened = new Map<string, Promise<Opened>>();
  const once: Open = source => {
    const key = source.id;
    if (!opened.has(key)) opened.set(key, open(source));
    return opened.get(key)!;
  };
  const subject = reading.title ?? reading.subject ?? "untitled";
  const running = new Map<number, Promise<{ i: number; finding: Finding }>>();
  let i = 0;
  const next = () => {
    const claim = reading.claims[i];
    if (!claim) return;
    const me = i++;
    const job = checkClaim(subject, claim, { open: once, ask }).then(finding => {
      for (const { id } of claim.sources) {
        uses.set(id, uses.get(id)! - 1);
        if (!uses.get(id)) opened.delete(id);
      }
      return { i: me, finding };
    });
    job.catch(() => {}); // it reaches the reader through the race below
    running.set(me, job);
  };
  while (running.size < AT_ONCE && i < reading.claims.length) next();
  while (running.size) {
    const done = await Promise.race(running.values());
    running.delete(done.i);
    signal?.throwIfAborted();
    yield done.finding;
    next();
  }
}
