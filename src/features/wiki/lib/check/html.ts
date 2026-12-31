// A web page, or a paper's XML, as the text a reader would see. Losing a
// paragraph makes a true claim look false, so when it isn't clear whether
// something is part of the article it stays in. One pass and no backtracking,
// because the page is a stranger's and may be 25 MB of traps.

export type Block = { text: string; link: number; kind: "p" | "h" | "row" }; // link: how many of its characters are links
export type Page = {
  title: string;
  blocks: Block[];
  meta: Record<string, string>;
  data: string[]; // ld+json, unparsed
  refresh?: string; // where a meta refresh goes
  next?: string; // rel=next
  scripts: number;
  password: boolean;
  shell: boolean; // an empty box for a script to fill
};

const LATIN = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(" ");
const GREEK = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega".split(" ");
const NAMED = new Map<string, string>([
  ...LATIN.map((n, i) => [n, String.fromCharCode(160 + i)] as const),
  ...GREEK.map((n, i) => [n, String.fromCharCode(945 + i)] as const),
  ...GREEK.filter(n => n !== "sigmaf").map(n => [n[0].toUpperCase() + n.slice(1), String.fromCharCode(913 + GREEK.indexOf(n))] as const),
  ...Object.entries({
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„",
    hellip: "…", bull: "•", dagger: "†", Dagger: "‡", permil: "‰", prime: "′", Prime: "″", lsaquo: "‹", rsaquo: "›", euro: "€", trade: "™", minus: "−",
    le: "≤", ge: "≥", ne: "≠", asymp: "≈", infin: "∞", radic: "√", sum: "∑", part: "∂", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔",
    ensp: " ", emsp: " ", thinsp: " ", zwnj: "", zwj: "", lrm: "", rlm: "", OElig: "Œ", oelig: "œ", Scaron: "Š", scaron: "š", Zcaron: "Ž", zcaron: "ž",
    Yuml: "Ÿ", fnof: "ƒ", circ: "ˆ", tilde: "˜", lsquor: "‚", rsquor: "’", lbrack: "[", rbrack: "]", lpar: "(", rpar: ")", comma: ",", period: ".",
    colon: ":", semi: ";", num: "#", percnt: "%", dollar: "$", excl: "!", quest: "?", equals: "=", plus: "+", ast: "*", sol: "/", bsol: "\\", lowbar: "_",
    hyphen: "‐", dash: "‐", horbar: "―", nbhy: "‑", tab: " ", Tab: " ", NewLine: "\n", cacute: "ć", Cacute: "Ć", ccaron: "č", Ccaron: "Č", lstrok: "ł", Lstrok: "Ł",
    nacute: "ń", sacute: "ś", Sacute: "Ś", eogon: "ę", aogon: "ą", zdot: "ż", zacute: "ź", ecaron: "ě", rcaron: "ř", gbreve: "ğ", inodot: "ı", scedil: "ş", Scedil: "Ş", imath: "ı",
  }),
]);

export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,30}));?/gi, (whole, hex, dec, name) => {
    if (name) return NAMED.get(name) ?? whole;
    let code = hex ? parseInt(hex, 16) : Number(dec);
    if (code >= 128 && code < 160) return new TextDecoder("windows-1252").decode(new Uint8Array([code])); // what browsers do with &#146;
    if (code > 0x10ffff || !code || (code >= 0xd800 && code < 0xe000)) code = 0xfffd;
    return String.fromCodePoint(code);
  });
}

// The page's characters. A header or tag naming the wrong charset is common, so
// bytes that are valid UTF-8 are read as UTF-8 whatever they claim to be.
export function decode(body: Uint8Array, type = ""): string {
  const [a, b, c] = body;
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(body);
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(body);
  if (a === 0xef && b === 0xbb && c === 0xbf) return new TextDecoder().decode(body);
  const head = Buffer.from(body.buffer, body.byteOffset, Math.min(body.length, 4096)).toString("latin1");
  const said = (/charset\s*=\s*["']?([\w:.-]+)/i.exec(type) ?? /<meta[^>]{0,300}?charset\s*=\s*["']?\s*([\w:.-]+)/i.exec(head) ?? /^\s*<\?xml[^>]{0,200}encoding\s*=\s*["']([\w:.-]+)/i.exec(head))?.[1].toLowerCase();
  const as = (label: string, fatal = false) => {
    try {
      return new TextDecoder(label, { fatal }).decode(body);
    } catch {
      return null;
    }
  };
  if (said && /^(utf-16|iso-2022|hz-)/.test(said)) return as(said) ?? as("utf-8")!; // these look like valid UTF-8 and aren't
  const utf = as("utf-8", true);
  if (utf !== null) return utf;
  if (said && !/^utf-?8$/.test(said)) return as(said) ?? as("windows-1252")!;
  // says UTF-8 or nothing. A few bad bytes in real UTF-8 are damage, mostly bad ones are an old page
  const loose = as("utf-8")!;
  const bad = loose.split("\ufffd").length;
  const good = loose.match(/[\u0080-\ufffc]/g)?.length ?? 0;
  return good > bad ? loose : as("windows-1252")!;
}

const attrs = (tag: string) => {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) out[m[1].toLowerCase()] ??= decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
};

const words = (list: string) => new Set(list.split(" "));
// thrown away with everything inside
const DROP = words("script style noscript svg iframe textarea select template math-annotation annotation annotation-xml");
const DROP_XML = words("journal-meta article-id article-categories contrib-group aff permissions tex-math ref-list object-id counts history pub-date author-notes custom-meta-group kwd-group");
const BREAK = words("p div br hr h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table caption thead tbody tfoot tr section article aside main header footer nav blockquote figure figcaption address pre form fieldset legend details summary center body html title sec label list list-item disp-quote fig table-wrap table-wrap-foot fn abstract trans-abstract def-item boxed-text article-title subtitle alt-text verse-line speech option button dialog hgroup video audio");
const HEAD = words("h1 h2 h3 h4 h5 h6");
// menus and pop-ups. Real sentences found inside one stay
const MENU_ROLE = /^(navigation|search|dialog|alertdialog|menu|menubar)$/;
const COOKIES = /onetrust|didomi|qc-cmp|cookie-?(banner|consent|notice|bar|law)|(gdpr|consent)-?(banner|modal|popup)|cybotcookie/i;

// Without the bars and spaces at its ends. A pattern for the end would start
// again at every bar in a page full of them, and take hours.
function unbar(s: string): string {
  let [a, b] = [0, s.length];
  while (a < b && /[\s|]/.test(s[a])) a++;
  while (b > a && /[\s|]/.test(s[b - 1])) b--;
  return s.slice(a, b);
}

export function readHtml(html: string, xml = false): Page {
  const page: Page = { title: "", blocks: [], meta: {}, data: [], scripts: 0, password: false, shell: false };
  const { blocks } = page;
  let cur = "";
  let link = 0;
  let inLink = 0;
  let heading = 0;
  let row = 0; // inside this many table cells
  let isRow = false;
  let pre = 0;
  let bullet = false;
  let article = 0;
  const menus: { tag: string; depth: number; at: number; all: boolean }[] = [];

  const flush = () => {
    const text = unbar(pre ? cur.replace(/[^\S\n]+/g, " ") : cur.replace(/\s+/g, " "));
    if (text && !/^(advertisement|skip to (main )?content)$/i.test(text)) blocks.push({ text: (bullet && !isRow ? "- " : "") + text, link: Math.min(link, text.length), kind: isRow ? "row" : heading ? "h" : "p" });
    cur = "";
    link = 0;
    if (text) bullet = isRow = false;
  };
  const say = (raw: string) => {
    const s = decodeEntities(raw);
    cur += s;
    if (inLink) link += s.trim().length;
    if (cur.length > 20_000) flush(); // no paragraph is this long, and a trap could be
  };

  const lost = new Set<string>(); // tags that never close, so their contents can't be skipped
  let quotes = true;
  let at = 0;
  while (at < html.length) {
    const lt = html.indexOf("<", at);
    if (lt < 0) {
      say(html.slice(at));
      break;
    }
    if (lt > at) say(html.slice(at, lt));
    const c = html.charCodeAt(lt + 1);
    if (c === 33 || c === 63) {
      // <!-- -->, <![CDATA[ ]]>, <!doctype>, <?xml?>
      if (html.startsWith("<!--", lt)) {
        const end = lost.has("!") ? -1 : html.indexOf("-->", lt + 4);
        if (end < 0) lost.add("!"); // never closed: keep what follows rather than lose the page
        at = end < 0 ? lt + 4 : end + 3;
      } else if (html.startsWith("<![CDATA[", lt)) at = lt + 9;
      else at = (html.indexOf(">", lt) + 1 || html.length);
      continue;
    }
    if (!(c === 47 || (c >= 65 && c <= 90) || (c >= 97 && c <= 122))) {
      say("<"); // "p < 0.05"
      at = lt + 1;
      continue;
    }
    // the end of the tag, past any > in a quoted attribute
    let gt = -1;
    if (quotes && c !== 47) {
      let q = 0;
      for (let i = lt + 1; i < html.length; i++) {
        const k = html.charCodeAt(i);
        if (q) q = k === q ? 0 : q;
        else if (k === 62) {
          gt = i;
          break;
        } else if ((k === 34 || k === 39) && /[=\s]/.test(html[i - 1])) q = k;
      }
      if (gt < 0) quotes = false; // a stray quote ran to the end. Don't scan that far for every tag
    }
    if (gt < 0) gt = html.indexOf(">", lt);
    if (gt < 0) break;
    const closing = c === 47;
    const name = /^[^\s/>]*/.exec(html.slice(lt + (closing ? 2 : 1), Math.min(gt, lt + 40)))![0].toLowerCase().replace(/^(jats|mml|m):/, "");
    const raw = html.slice(lt, Math.min(gt, lt + 20_000));
    at = gt + 1;

    if (closing) {
      if (name === "a" || name === "xref" || name === "ext-link") inLink = 0;
      else if (name === "td" || name === "th") row = Math.max(0, row - 1);
      else if (name === "article") article = Math.max(0, article - 1);
      const top = menus.at(-1);
      if (BREAK.has(name)) {
        if (row && name !== "tr" && name !== "table" && cur.length - cur.lastIndexOf(" | ") < 100) cur += " ";
        else flush();
        if (HEAD.has(name) || name === "title") heading = 0;
        if (name === "pre") pre = Math.max(0, pre - 1);
        if (name === "li" || name === "list-item") bullet = false;
      }
      if (top?.tag === name && --top.depth === 0) {
        menus.pop();
        flush();
        const inside = blocks.splice(top.at);
        const size = inside.reduce((n, b) => n + b.text.length, 0);
        if (!top.all || size > 5000) for (const b of inside) if (b.text.length - b.link >= 120 || (b.kind === "row" && b.link < b.text.length / 2)) blocks.push(b); // one push can't take 100,000
      }
      continue;
    }

    const drop = name === "title" ? !xml : (DROP.has(name) || (xml && DROP_XML.has(name))) && !(name === "template" && /shadowrootmode/i.test(raw));
    if (drop && !raw.endsWith("/") && !lost.has(name)) {
      const end = new RegExp(`</(?:jats:|mml:)?${name}\\s*>`, "gi");
      end.lastIndex = at;
      const found = end.exec(html);
      const inside = html.slice(at, found ? found.index : at);
      if (name === "script") {
        page.scripts++;
        if (/ld\+json/i.test(raw) && inside.length < 2_000_000) page.data.push(inside);
      }
      if (name === "title") page.title ||= decodeEntities(inside).replace(/\s+/g, " ").trim().slice(0, 500);
      if (found) at = end.lastIndex;
      else if (name === "script" || name === "style") break;
      else lost.add(name);
      continue;
    }

    if (name === "a" || name === "xref" || name === "ext-link") inLink = 1;
    else if (name === "meta") {
      const a = attrs(raw);
      const key = (a.name ?? a.property ?? "").toLowerCase();
      if (key && a.content) page.meta[key] ??= a.content;
      if (/^refresh$/i.test(a["http-equiv"] ?? "")) {
        const to = /^\s*(\d+)[\s;,]+(?:url\s*=\s*)?["']?([^"']+)/i.exec(a.content ?? "");
        // a longer wait is a news page reloading itself
        if (to && Number(to[1]) <= 5) page.refresh ??= to[2].trim();
      }
    } else if (name === "link") {
      const a = attrs(raw);
      if (/^next$/i.test(a.rel ?? "")) page.next ??= a.href;
    } else if (name === "input") {
      if (/type\s*=\s*["']?password/i.test(raw)) page.password = true;
    } else if (name === "img") {
      const alt = /\salt\s*=/i.test(raw) ? (attrs(raw).alt ?? "") : "";
      if (alt.length > 20) say(` [Image: ${alt}] `); // often the only words a chart has
    } else if (name === "sup") {
      // 10<sup>6</sup> mustn't read as 106. A footnote mark needs only a gap
      if (/^\s*(<a|<xref|\[)/i.test(html.slice(at, at + 12))) cur += " ";
      else if (/^\s*[-−–+\d]/.test(decodeEntities(html.slice(at, at + 12)))) cur += inLink ? " " : "^";
    } else if (name === "td" || name === "th") {
      if (cur.trim()) cur += " | ";
      row++;
      isRow = true;
    } else if (name === "article") article++;
    if ((name === "div" || name === "app-root" || name === "main") && /\b(root|app|__next|__nuxt|app-root|react-root)\b/i.test(raw) && /^\s*<\//.test(html.slice(at, at + 40))) page.shell = true;

    if (BREAK.has(name)) {
      if (row && name !== "tr" && name !== "table" && cur.length - cur.lastIndexOf(" | ") < 100) cur += " ";
      else flush();
      if (name === "tr" || name === "table") {
        flush();
        row = 0;
      }
      if (HEAD.has(name) || (xml && (name === "title" || name === "article-title"))) heading = 1;
      else if (!row) heading = 0;
      if (name === "li" || name === "list-item") bullet = true;
      if (name === "pre") pre++;
    }

    const top = menus.at(-1);
    if (top?.tag === name) top.depth++;
    else if (menus.length < 6 && /^(nav|div|section|aside|ul|footer|form|header|dialog)$/.test(name)) {
      const cookies = COOKIES.test(raw) && !/^(body|html)$/.test(name);
      const role = /\brole\s*=\s*["']?(\w+)/i.exec(raw)?.[1] ?? "";
      if (name === "nav" || (name === "footer" && !article) || MENU_ROLE.test(role) || cookies) {
        flush();
        menus.push({ tag: name, depth: 1, at: blocks.length, all: cookies });
      }
    }
  }
  flush();
  return page;
}

export const textOf = (page: Page) => page.blocks.map(b => (b.kind === "h" ? `\n## ${b.text}` : b.text)).join("\n").trim();
// how much of the page is sentences and figures, not links and labels
export const prose = (blocks: Block[]) => blocks.reduce((n, b) => (b.text.length - b.link >= (b.kind === "row" ? 1 : /[\u3040-\u9fff\uac00-\ud7af]/.test(b.text) ? 20 : 60) ? n + b.text.length - b.link : n), 0);
