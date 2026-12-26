import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decode, decodeEntities, prose, readHtml, textOf, type Page } from "./html.ts";
import { type Fetch, fetchUrl, type Got, NetError, type Why } from "./net.ts";
import { readPdf } from "./pdf.ts";
import type { Open, Opened, Source } from "./types.ts";

// Opens a cited source and returns the words in it. Tries the link, then an
// archived copy, then for a paper the free full text, then its abstract.
//
// The mistake that matters is taking some other page for the source: a paywall,
// a "not found" page or a parked domain doesn't back the claim, and a true claim
// would look false. So a page has to look like it opened, and one that only might
// have is `partial`, which tells the judge that nothing follows from a gap in it.

type Ok = Extract<Opened, { ok: true }>;

const LONGEST = 3_000_000; // characters kept of a source: past a long book, and what searching it for a quote can afford
const LONGEST_PAGE = 8_000_000; // characters read of a page, tags and all: 25 MB of them can stop the server for ten seconds and take a gigabyte
const SHORT = 1500; // characters of sentences: less than this and a warning on the page is about the page

// Titles and headings of a page that isn't there.
const MISSING = /^\W*(?:(?:error|http|code|erreur|fehler)\W*)*(?:404|410)\W*(?:$|[-–|:•·]|error|not found|page|file)|\b(?:page|file|article|content|document|url|story|item) (?:you (?:requested|are looking for|were looking for) )?(?:was |is |could |can|has |does)?(?:not|n[o']t)? ?(?:be )?(?:found|exist|available)\b.{0,30}$|^\W*(?:not found|page (?:missing|unavailable|removed)|nothing (?:was )?found)\W*(?:$|[-–|:])|no longer (?:available|exists)|(?:can.?t|cannot|couldn.?t|could not) (?:find|be found)|p[áa]gina n(?:o|ão) (?:encontrada|existe)|page (?:introuvable|non trouv[ée]e)|seite (?:wurde )?nicht gefunden|pagina non trovata|pagina niet gevonden|страница не найдена|ページが見つかりません|页面不存在|找不到(?:页面|網頁)/i;
const MISSING_BODY = /(?:page|article|story|file|content|document|link|url)\b.{0,60}(?:not (?:be )?found|no longer (?:exists?|available)|does ?n.t exist|does not exist|(?:has|have|was|been) (?:been )?(?:removed|deleted|moved))|(?:couldn.t|could not|can.?t|cannot) find (?:the|that|this|your) (?:page|article|story|file)|404 (?:error|not found)|error 404/i;
const PARKED = /(?:domain|website)(?: name)? (?:[\w.-]+ )?(?:is|may be|could be|might be) (?:for sale|available for purchase|parked|expired)|buy this domain|domain (?:has )?expired|inquire about this domain|parked (?:free|domain)|this domain (?:is|was) (?:registered|parked)|make an offer on this domain|get this domain/i;
const PARKED_HTML = /sedoparking|parkingcrew|bodis\.com|hugedomains\.com|afternic\.com|dan\.com\/buy|parklogic|domainmarket\.com/i;
const ROBOT = /checking (?:your|if the site) (?:browser|connection)|just a moment|attention required|verify (?:that )?you(?: a|')re (?:not a robot|(?:a )?human)|are you a (?:robot|human)|unusual traffic|captcha|access (?:to this page has been |is |was )?(?:denied|forbidden)|pardon our interruption|request (?:was |has been )?blocked|you have been blocked|bot detection|security check|not available in your (?:region|country|location)|unavailable (?:in|for) (?:your|most european)/i;
const SCRIPT = /(?:enable|turn on|activate|requires?|need|without|support) (?:\w+ ){0,3}java ?script|java ?script (?:is |to be |must be )?(?:\w+ )?(?:disabled|required|enabled|not enabled|turned off)|browser (?:is )?(?:out of date|not supported|unsupported)|(?:activer|activez|habilita\w*|aktivieren sie) (?:\w+ )?javascript/i;
const COOKIES = /cookie|consent|we value your privacy|our partners|your privacy choices|before you continue|datenschutz|confidentialité/i;
const LOGIN = /^\W*(?:log ?-?in|sign ?-?in|log on|register|create (?:an )?account|anmelden|connexion|iniciar sesión)\b/i;
// Words only a cut-off page uses, then words that also sit in the header of an open one.
const PAYWALL = /(?:subscribe|sign up|register|log ?in|sign in|join)(?: now| today)? (?:to|and) (?:continue|keep|read|unlock|finish|access|view)(?: \w+)? ?(?:reading|the (?:full|rest|entire)|this (?:article|story|content)|full|unlimited)|to (?:continue|keep) reading,? (?:this|please|subscribe|sign|log|create|you)|(?:article|story|content|page) is (?:only )?(?:for|available (?:only )?to|reserved for|exclusive to|exclusively for) (?:paid |paying |our |registered )?(?:subscribers|members)|(?:reached|used|exceeded) your (?:\w+ ){0,4}(?:limit|articles)|(?:free|remaining) articles? (?:left|remaining)|subscribers? only|subscriber.exclusive|unlock (?:this|the full) (?:article|story)|get (?:full )?access to this (?:article|chapter|content)|access (?:through|via) your institution|purchase (?:access|pdf|this article|instant access)|rent (?:this article|or buy)|buy (?:article|this article|pdf)|check access to|(?:this is|you're reading) a preview|preview of subscription content|réservé aux abonnés|il vous reste .{0,20}% de cet article|la suite est réservée|weiterlesen mit|nur für abonnenten|jetzt weiterlesen|suscríbe(?:te|se) para (?:seguir|continuar|leer)|contenido exclusivo para suscriptores|contenuto riservato|abbonati per|conteúdo exclusivo para assinantes/i;
const PAYWALL_MAYBE = /already (?:a|an) (?:\w+ )?(?:subscriber|member)|have an account\? (?:log|sign) in|subscribe (?:now|today)? ?(?:for|from) (?:only |just )?[$£€]|start your free trial|sign up for (?:a )?free (?:account|trial)/i;

// Pages that open but never hold the whole source: a listing, a preview, a video.
const PREVIEW = /^(?:www\.)?(?:pubmed\.ncbi\.nlm\.nih\.gov|(?:ui\.)?adsabs\.harvard\.edu|jstor\.org|semanticscholar\.org|researchgate\.net|academia\.edu|papers\.ssrn\.com|worldcat\.org|search\.worldcat\.org|goodreads\.com|openlibrary\.org|youtube\.com|m\.youtube\.com|youtu\.be|vimeo\.com|books\.google\.[a-z.]+|amazon\.[a-z.]+|imdb\.com)$/;
const ARCHIVE = /^(?:web\.archive\.org|archive\.(?:today|ph|is|li|vn|fo|md)|(?:www\.)?webcitation\.org|(?:www\.)?webarchive\.org\.uk|(?:www\.)?perma\.cc|ghostarchive\.org)$/;

// The address inside an archive's: /web/20200102030405id_/https://example.com/a
const inner = (url: string) => /^https?:\/\/[^/]*archive[^/]*\/(?:web\/)?\d{1,14}(?:[a-z]{2}_)?\/(.+)$/i.exec(url)?.[1].replace(/^(?!https?:\/\/)/i, "http://").replace(/^(https?:)\/+/i, "$1//");
const path = (url: URL) => url.pathname.replace(/\/(?:index|default|home)(?:\.\w+)?\/?$/i, "/").replace(/\/+$/, "");
const site = (url: URL) => url.hostname.replace(/^www\./, "");

// Did we end up on a front page or a section page, instead of the page asked for?
function strayed(asked: string, got: string): "home" | "login" | "consent" | "above" | null {
  const from = URL.parse(inner(asked) ?? asked);
  const to = URL.parse(inner(got) ?? got);
  if (!from || !to || from.href === to.href) return null;
  if (/^(?:consent|consentmanager|privacy|gdpr)\./.test(to.hostname) || /\/(?:consent|gdpr|cookie-?wall|privacy-gate)(?:\/|$)/i.test(to.pathname)) return "consent";
  const gate = /\/(?:log-?in|sign-?in|sso|oauth\d?|auth|register|subscribe|subscription|paywall|account)(?:\/|\.|$)/i;
  if ((gate.test(to.pathname) && !gate.test(from.pathname)) || /^(?:login|signin|auth|sso|idp|accounts?)\./.test(to.hostname)) return "login";
  const [a, b] = [path(from), path(to)];
  const deep = a !== "" || from.search.length > 1;
  if (deep && (b === "" || (/^\/[a-z]{2}(?:[-_][a-z]{2})?$/i.test(b) && b !== a)) && to.search.length < 2) return "home";
  if (deep && site(from) === site(to) && a !== b && a.startsWith(b + "/") && !/\d/.test(b.split("/").at(-1)!)) return "above";
  if (deep && /\/(?:404|not-?found|page-?not-?found|error)(?:\.\w+|\/|$)/i.test(b)) return "home";
  return null;
}

const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
// Is the cited title anywhere on the page? A page that has almost none of its
// words is probably another page at the same address.
function titled(source: Source, text: string): boolean {
  const words = [...new Set(plain(source.title ?? "").match(/[\p{L}\p{N}]{4,}/gu))];
  if (words.length < 3) return true;
  const on = plain(text);
  return words.filter(w => on.includes(w)).length / words.length > 0.34;
}

type LdJson = { free: boolean | null; body: string; title: string };
// What the page says about itself to search engines: whether it's behind a
// paywall, and often the whole article, even when a script draws the page.
function described(page: Page): LdJson {
  const out: LdJson = { free: null, body: "", title: "" };
  let left = 5000;
  const walk = (x: unknown, depth: number) => {
    if (!x || typeof x !== "object" || depth > 8 || left-- < 0) return;
    if (Array.isArray(x)) return x.forEach(y => walk(y, depth + 1));
    const o = x as Record<string, unknown>;
    if ("isAccessibleForFree" in o && !("cssSelector" in o)) out.free = !/^(false|no)$/i.test(String(o.isAccessibleForFree).replace(/.*\//, ""));
    if (typeof o.articleBody === "string" && o.articleBody.length > out.body.length) out.body = o.articleBody;
    if (typeof o.headline === "string") out.title ||= o.headline;
    Object.values(o).forEach(y => walk(y, depth + 1));
  };
  for (const raw of page.data) {
    try {
      walk(JSON.parse(raw), 0);
    } catch {
      // plenty of these are broken
    }
  }
  if (/<\/?[a-z]/i.test(out.body)) out.body = textOf(readHtml(out.body));
  out.body = decodeEntities(out.body).trim();
  return out;
}

function judgePage(page: Page, html: string, asked: string, got: Got, source: Source, paper: boolean): Opened {
  const no = (why: Why): Opened => ({ ok: false, why });
  const about = described(page);
  const long = prose(page.blocks);
  let text = textOf(page);
  const short = long < SHORT;
  const headings = [page.title, page.meta["og:title"] ?? "", ...page.blocks.filter(b => b.kind === "h").slice(0, 3).map(b => b.text)];
  const title = (page.meta.citation_title || page.meta["og:title"] || about.title || page.title || headings[3] || "").trim();

  const where = strayed(asked, got.url);
  if (where === "home") return no("gone");
  if (where === "login") return no("paywall");
  if (where === "consent") return no("blocked");
  // an article may be about missing pages, so a long one needs the warning as its first heading
  if (headings.slice(0, long < 5000 ? undefined : 0).some(h => h.length < 120 && MISSING.test(h))) return no("gone");
  if (short) {
    const top = text.slice(0, 6000);
    if (PARKED.test(top) || (PARKED_HTML.test(html.slice(0, 200_000)) && long < 600)) return no("gone");
    if (ROBOT.test(headings.join("\n")) || (ROBOT.test(top) && long < 800)) return no("blocked");
    if (MISSING_BODY.test(top) && long < 800) return no("gone");
    if ((page.password || LOGIN.test(page.title)) && long < 800) return no("paywall");
  }

  // the article a script would have drawn
  const hidden = about.body.length > 600 && about.body.length > long * 0.8 && !plain(text).includes(plain(about.body.slice(0, 80)));
  if (hidden) text = `${text}\n\n${about.body}`.trim();
  const size = hidden ? about.body.length + long : long;

  const wall = page.blocks.findIndex(b => PAYWALL.test(b.text));
  if (wall >= 0 || about.free === false) {
    const before = wall < 0 ? long : prose(page.blocks.slice(0, wall));
    if (size < 600 || (before < 300 && size < SHORT)) return no("paywall");
  }
  if (short && !hidden) {
    const rest = prose(page.blocks.filter(b => !COOKIES.test(b.text)));
    if (rest < 400 && COOKIES.test(text)) return no("blocked");
    if ((SCRIPT.test(text) || SCRIPT.test(/<noscript[^>]*>([\s\S]{0,500})/i.exec(html)?.[1] ?? "")) && rest < 400) return no("blocked");
    if (page.shell && rest < 400) return no("blocked");
    if (text.length < 200 && page.scripts) return no("blocked");
    if (text.length < 40) return no("unreadable");
  }

  const next = page.next && URL.parse(page.next, got.url);
  const here = URL.parse(got.url)!;
  const more = !!next && ((next.pathname === here.pathname && /page|p=|start/.test(next.search)) || (next.pathname.startsWith(here.pathname.replace(/\/$/, "") + "/") && /\/(?:page\/?)?\d+\/?$/.test(next.pathname)));
  const host = URL.parse(inner(got.url) ?? got.url)?.hostname ?? "";
  const partial =
    wall >= 0 || about.free === false || (PAYWALL_MAYBE.test(text) && size < 5000) || // cut short by a paywall, perhaps
    size < 400 || // hardly anything there
    where === "above" || more || PREVIEW.test(host) ||
    ((paper || page.meta.citation_doi || page.meta.citation_title) && size < 12_000) || // a paper's landing page has the abstract
    (/\.pdf$/i.test(URL.parse(inner(asked) ?? asked)?.pathname ?? "")) || // asked for a file, got a page about it
    !titled(source, `${title}\n${page.title}\n${text}`);
  return { ok: true, url: got.url, text, ...(title && { title }), ...(partial && { partial }) };
}

async function judgePdf(got: Got, source: Source, signal?: AbortSignal): Promise<Opened> {
  let pdf: Awaited<ReturnType<typeof readPdf>>;
  try {
    pdf = await readPdf(got.body, { signal });
  } catch {
    return { ok: false, why: "unreadable" }; // damaged, locked with a password, or a trap
  }
  const letters = pdf.pages.map(p => p.match(/[\p{L}\p{N}]/gu)?.length ?? 0);
  const total = letters.reduce((a, b) => a + b, 0);
  if (total < 100 || total / letters.length < 30) return { ok: false, why: "unreadable" }; // a scan: pictures of pages
  const text = pdf.pages.join("\n\n");
  if (text.split("\ufffd").length > total / 20) return { ok: false, why: "unreadable" };
  const partial = letters.filter(n => n < 20).length > letters.length / 5 || !titled(source, `${pdf.title}\n${text}`);
  return { ok: true, url: got.url, text, ...(pdf.title && { title: pdf.title }), ...(partial && { partial }) };
}

// one page that breaks something here shouldn't stop the whole check
const failed = (err: unknown): Opened => ({ ok: false, why: err instanceof NetError ? err.why : "unreadable" });
const statusWhy = (status: number): Why => (status === 401 || status === 402 || status === 407 ? "paywall" : status === 404 || status === 410 ? "gone" : "blocked");

type Web = { get: Fetch; signal?: AbortSignal };

// One address, whatever is at it. `pdf` is the file a paper's own page points to.
async function openUrl(asked: string, source: Source, paper: boolean, { get, signal }: Web): Promise<{ opened: Opened; pdf?: string }> {
  try {
    let got = await get(asked);
    for (;;) {
      if (got.status !== 200 && got.status !== 203) return { opened: { ok: false, why: statusWhy(got.status) } };
      const type = got.type.toLowerCase();
      const start = Buffer.from(got.body.subarray(0, 1024)).toString("latin1");
      if (start.includes("%PDF-")) return { opened: await judgePdf(got, source, signal) };
      if (!got.body.length) return { opened: { ok: false, why: "unreadable" } };
      const markup = /html|xml/.test(type) || /^\W{0,5}<(?:!doctype|html|\?xml|head|body|!--)/i.test(start);
      if (!markup && !(/^(?:text\/|application\/json)/.test(type) || !type) || start.includes("\0") && !/^(?:\xff\xfe|\xfe\xff)/.test(start) && !/utf-16/.test(type)) return { opened: { ok: false, why: "unreadable" } };
      const whole = decode(got.body, got.type);
      const html = whole.slice(0, LONGEST_PAGE);
      if (!markup) {
        const text = html.trim();
        if (text.length < 40) return { opened: { ok: false, why: "unreadable" } };
        const partial = text.length < 400 || !!strayed(asked, got.url) || !titled(source, text);
        return { opened: { ok: true, url: got.url, text, ...(partial && { partial }) } };
      }
      const page = readHtml(html);
      const base = inner(got.url);
      const to = page.refresh && URL.parse(page.refresh, base ?? got.url)?.href;
      if (to && to !== (base ?? got.url)) {
        // an archived page's refresh points at the live site: stay in the archive
        got = await get(base && !inner(to) ? got.url.slice(0, got.url.length - inTail(got.url).length) + to : to, got.hops + 1);
        continue;
      }
      const file = page.meta.citation_pdf_url;
      const opened = judgePage(page, html, asked, got, source, paper);
      if (opened.ok && html.length < whole.length) opened.partial = true;
      return { opened, pdf: file && URL.parse(file, got.url)?.href };
    }
  } catch (err) {
    return { opened: failed(err) };
  }
}
const inTail = (url: string) => /^https?:\/\/[^/]+\/(?:web\/)?\d{1,14}(?:[a-z]{2}_)?\/(.+)$/i.exec(url)?.[1] ?? "";

type Ids = { doi?: string; pmid?: string; pmcid?: string; arxiv?: string };

export function paperIds(source: Source): Ids {
  const ids: Ids = { doi: source.doi, pmid: source.pmid };
  for (const url of source.urls) {
    const u = URL.parse(inner(url) ?? url);
    if (!u) continue;
    const at = `${u.hostname}${u.pathname}`;
    if (/^(?:dx\.)?doi\.org$/.test(u.hostname)) ids.doi ??= safeDecode(u.pathname.slice(1));
    ids.pmid ??= /^(?:pubmed\.ncbi\.nlm\.nih\.gov|(?:www\.)?ncbi\.nlm\.nih\.gov\/pubmed)\/(\d+)/.exec(at)?.[1];
    ids.pmcid ??= /ncbi\.nlm\.nih\.gov\/(?:pmc\/)?articles\/(PMC\d+)/i.exec(at)?.[1].toUpperCase();
    ids.arxiv ??= /^(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf|html)\/((?:[a-z-]+(?:\.[a-z]{2})?\/)?\d[\d.]+\d(?:v\d+)?)/i.exec(at)?.[1];
  }
  ids.pmcid ??= /\bpmc\s*=\s*(?:PMC)?(\d{3,})/i.exec(source.raw)?.[1].replace(/^/, "PMC");
  ids.arxiv ??= /\b(?:arxiv|eprint)\s*[=:]\s*((?:[a-z-]+(?:\.[a-z]{2})?\/)?\d{4}[\d.]*\d(?:v\d+)?)/i.exec(source.raw)?.[1] ?? /^10\.48550\/arxiv\.(.+)$/i.exec(ids.doi ?? "")?.[1];
  ids.doi = ids.doi?.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "").trim() || undefined;
  ids.pmid = /\d+/.exec(ids.pmid ?? "")?.[0];
  return ids;
}
const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

const EPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest";
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi";
const doiUrl = (doi: string) => `https://doi.org/${encodeURIComponent(doi).replace(/%2F/gi, "/")}`;

// A paper's free full text, or its abstract marked partial.
async function openPaper(ids: Ids, source: Source, web: Web): Promise<Opened | null> {
  const ask = async (url: string) => {
    try {
      const got = await web.get(url);
      return got.status === 200 ? decode(got.body, got.type) : "";
    } catch {
      return "";
    }
  };
  const json = async (url: string) => {
    try {
      return JSON.parse(await ask(url));
    } catch {
      return null;
    }
  };
  const xml = (text: string) => readHtml(text, true);
  // the right paper? An id can be mistyped, or made up
  const give = (url: string, title: string, text: string, partial: boolean): Ok => ({ ok: true, url, text, ...(title && { title }), ...((partial || !titled(source, `${title}\n${text}`)) && { partial: true }) });

  type Hit = { doi?: string; pmid?: string; pmcid?: string; title?: string; abstractText?: string };
  const asked = ids.pmcid ? `PMCID:${ids.pmcid}` : ids.pmid && !ids.doi ? `EXT_ID:${ids.pmid} AND SRC:MED` : ids.doi ? `DOI:"${ids.doi.replace(/["\\]/g, "")}"` : "";
  const found: Hit[] = (asked && (await json(`${EPMC}/search?query=${encodeURIComponent(asked)}&format=json&resultType=core&pageSize=5`))?.resultList?.result) || [];
  const hit = found.find(h => (ids.pmcid ? h.pmcid === ids.pmcid : ids.pmid && !ids.doi ? h.pmid === ids.pmid : h.doi?.toLowerCase() === ids.doi?.toLowerCase()));
  const pmcid = ids.pmcid ?? hit?.pmcid;
  const pmid = ids.pmid ?? hit?.pmid;
  if (pmcid) {
    // the same XML from both, but Europe PMC can take most of a minute to send it
    for (const url of [`${EUTILS}?db=pmc&id=${pmcid.slice(3)}&rettype=xml`, `${EPMC}/${pmcid}/fullTextXML`]) {
      const text = await ask(url);
      const body = text.search(/<body[\s>]/);
      if (body < 0) continue; // a journal that only lets PMC show it
      // the rest of the front is ids and dates, digits that could be taken for the paper's
      const front = text.slice(0, body).match(/<(article-title|abstract|trans-abstract)[\s>][\s\S]*?<\/\1>/g) ?? [];
      const page = xml([...front.filter((f, i) => !i || !f.startsWith("<article-title")), text.slice(body)].join("\n"));
      if (prose(page.blocks) > 1000) return give(`https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`, tidyTitle(hit?.title) || page.blocks.find(b => b.kind === "h")?.text || "", textOf(page), false);
    }
  }
  if (ids.arxiv) {
    const { opened } = await openUrl(`https://arxiv.org/pdf/${ids.arxiv}`, source, false, web);
    if (opened.ok) return { ...opened, url: `https://arxiv.org/abs/${ids.arxiv}` };
  }
  const page = pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : ids.doi ? doiUrl(ids.doi) : "";
  if (hit?.abstractText) return give(page, tidyTitle(hit.title), textOf(xml(hit.abstractText)), true);
  if (pmid) {
    const text = await ask(`${EUTILS}?db=pubmed&id=${pmid}&rettype=abstract&retmode=xml`);
    const abstract = [...text.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map(m => `${/Label="([^"]*)"/.exec(m[1])?.[1].concat(": ") ?? ""}${textOf(xml(m[2]))}`).join("\n");
    if (abstract) return give(page, tidyTitle(/<ArticleTitle[^>]*>([\s\S]*?)<\/ArticleTitle>/.exec(text)?.[1]), abstract, true);
  }
  if (ids.doi) {
    const work = (await json(`https://api.crossref.org/works/${encodeURIComponent(ids.doi)}`))?.message;
    if (typeof work?.abstract === "string") return give(doiUrl(ids.doi), tidyTitle(work.title?.[0]), textOf(xml(work.abstract)), true);
    if (work) return { ok: false, why: "paywall" };
  }
  return hit ? { ok: false, why: "paywall" } : null; // it exists, and nothing of it is free
}
const tidyTitle = (title?: string) => (typeof title === "string" ? textOf(readHtml(title, true)).replace(/\s+/g, " ").replace(/\.$/, "") : "");

// The raw capture, without the archive's own toolbar and rewritten links.
const rawCapture = (url: string) => url.replace(/^(?:https?:)?\/\/(?:www\.|web\.)?archive\.org\/(?:web\/)?(\d{1,14})(?:[a-z]{2}_|\*)?\//i, "https://web.archive.org/web/$1id_/");
const forReaders = (url: string) => url.replace(/^(https:\/\/web\.archive\.org\/web\/\d+)id_\//, "$1/");

// A sentence can cite a hundred pages of 25 MB, so only a few are open at once,
// over every check that's running.
const AT_ONCE = 6;
let busy = 0;
const queue: (() => void)[] = [];

type Options = { fetch?: Fetch; signal?: AbortSignal };
export async function openSource(source: Source, { signal, fetch: get = (url, hops) => fetchUrl(url, hops, { signal }) }: Options = {}): Promise<Opened> {
  if (busy >= AT_ONCE) await new Promise<void>(go => queue.push(go));
  else busy++;
  try {
    if (signal?.aborted) return { ok: false, why: "blocked" };
    return await openFirst(source, { get, signal });
  } finally {
    // the place goes straight to the next in line
    const next = queue.shift();
    if (next) next();
    else busy--;
  }
}

async function openFirst(source: Source, web: Web): Promise<Opened> {
  const ids = paperIds(source);
  const paper = !!(ids.doi || ids.pmid || ids.pmcid || ids.arxiv);
  let why: Why | undefined; // the first reason is the live page's, which is the one a reader can act on
  let best: Ok | undefined;
  const done = (opened: Opened, archived = false): opened is Ok => {
    if (!opened.ok) {
      why ??= opened.why;
      return false;
    }
    const cut = opened.text.length > LONGEST; // what was cut off could be what backs the claim
    const mine: Ok = { ...opened, url: forReaders(opened.url), ...(cut && { text: opened.text.slice(0, LONGEST), partial: true }), ...(archived && { archived }) };
    if (!best || !mine.partial || (best.partial && mine.text.length > best.text.length * 2)) best = mine;
    return !mine.partial;
  };

  const urls = [...new Set(source.urls.map(u => u.trim()).filter(Boolean))];
  // these sites' pages are abstracts or refuse programs, and openPaper asks the same place properly
  const own = (url: string) => /^(?:(?:www\.|export\.)?arxiv\.org|pubmed\.ncbi\.nlm\.nih\.gov|pmc\.ncbi\.nlm\.nih\.gov|(?:www\.)?ncbi\.nlm\.nih\.gov)$/.test(URL.parse(inner(url) ?? url)?.hostname ?? "") && !!(ids.pmid || ids.pmcid || ids.arxiv);
  const ours = urls.filter(u => !own(u));
  if (!urls.length && ids.doi && !ids.arxiv) ours.push(doiUrl(ids.doi));
  const lost: string[] = [];
  for (const url of ours) {
    const archived = ARCHIVE.test(URL.parse(url)?.hostname ?? "") || /^https?:\/\/(?:www\.)?archive\.org\/web\//.test(url);
    const { opened, pdf } = await openUrl(archived ? rawCapture(url) : url, source, paper, web);
    if (done(opened, archived)) return best!;
    if (pdf && opened.ok && pdf !== url && done((await openUrl(pdf, source, false, web)).opened, archived)) return best!;
    if (!archived) lost.push(url);
  }
  // the year it was published first: a dead page's newest capture is often of its tombstone
  const year = /\b(?:199[6-9]|20\d\d)\b/.exec(source.date ?? "")?.[0];
  if (!urls.some(u => /^https?:\/\/(?:web\.)?archive\.org\/web\//.test(u)) || !best)
    for (const url of lost) {
      if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(url) || !shareable(url)) continue;
      for (const when of year ? [`${year}1231`, "2"] : ["2"])
        if (done((await openUrl(`https://web.archive.org/web/${when}id_/${url}`, source, paper, web)).opened, true)) return best!;
    }
  if (paper) {
    const opened = await openPaper(ids, source, web);
    if (opened && done(opened)) return best!;
  }
  if (best) return best;
  if (why) return { ok: false, why };
  if (paper) return { ok: false, why: "gone" };
  return { ok: false, why: source.isbn || /cite book/i.test(source.raw) ? "book" : "no link" };
}

// Only an address anyone could visit is passed on to the archive, and never the
// password in it.
function shareable(url: string): boolean {
  const u = URL.parse(url);
  return !!u && /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port && u.hostname.includes(".") && !/^[\d.]+$|^\[|\.(?:local|internal|intranet|lan|home|corp)$/.test(u.hostname);
}

// Remembers what opened, in a folder, for a sweep that meets the same source in
// many articles or is run again. A failure is only kept for a day, since a site
// that was busy may not be tomorrow.
export function cached(open: Open, dir: string): Open {
  const now = new Map<string, Promise<Opened>>();
  return source => {
    if (!source.urls.length && !source.doi && !source.pmid) return open(source);
    // the title is in the key because a page that doesn't match it is marked partial
    const key = createHash("sha256").update(JSON.stringify([source.urls, source.doi, source.pmid, source.title])).digest("hex");
    const file = join(dir, key.slice(0, 2), `${key}.json`);
    const run = async (): Promise<Opened> => {
      try {
        const kept = JSON.parse(await readFile(file, "utf8")) as { at: number; opened: Opened };
        if (kept.opened.ok || Date.now() - kept.at < 86_400_000) return kept.opened;
      } catch {
        // not there yet, or half written by an older run
      }
      const opened = await open(source);
      await mkdir(join(dir, key.slice(0, 2)), { recursive: true });
      const part = `${file}.${randomUUID()}`;
      await writeFile(part, JSON.stringify({ at: Date.now(), urls: source.urls, opened }));
      await rename(part, file);
      return opened;
    };
    let going = now.get(key);
    if (!going) now.set(key, (going = run().finally(() => now.delete(key))));
    return going;
  };
}
