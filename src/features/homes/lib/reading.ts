// Reading a posting by rule. Every fact comes from the site's own form or from
// a line of the posting, and keeps that line. A topic is settled when
// everything said about it agrees. What's brought up but not settled is the
// only thing left to ask Claude about (server/ask.ts).

export const TOPICS = ["kind", "utilities", "laundry", "parking", "pets", "furnished", "lease"] as const;
export type Topic = (typeof TOPICS)[number];
export const TOPIC_NAMES: Record<Topic, string> = { kind: "what it is", utilities: "utilities", laundry: "laundry", parking: "parking", pets: "pets", furnished: "furniture", lease: "lease" };

// Every answer there is, and how the page says it. A lease is a number of months.
export const ANSWERS = {
  kind: { basement: "basement suite", upper: "upper part of a house", coach: "coach house", room: "a room in a shared home", house: "house", townhouse: "townhouse", duplex: "duplex", apartment: "apartment" },
  utilities: { all: "included", some: "some included", extra: "extra" },
  laundry: { suite: "in the suite", shared: "shared", none: "none" },
  parking: { included: "included", extra: "costs extra", street: "on the street", none: "none" },
  pets: { ok: "ok", ask: "ask first", no: "no pets" },
  furnished: { yes: "furnished", partly: "partly furnished", either: "furnished or not", no: "unfurnished" },
} as const;

export type Form = Partial<Record<Topic, string>>; // what the site's own form says
export type Fact = { topic: Topic; value: string; quote: string | null; by: "site" | "words" | "claude" };
export type Check = { says: string; quote: string | null }; // worth checking before getting excited
export type Reading = {
  facts: Fact[];
  who: Check[]; // who they will and won't rent to
  checks: Check[];
  open: Topic[]; // brought up, but not settled
};

export function sayFact({ topic, value }: Pick<Fact, "topic" | "value">): string {
  if (topic === "lease") {
    const months = Number(value);
    if (months === 1) return "month to month";
    return months % 12 ? `${months} months` : months === 12 ? "1 year" : `${months / 12} years`;
  }
  return (ANSWERS[topic] as Record<string, string>)[value] ?? value;
}
export const isAnswer = (topic: Topic, value: string) => (topic === "lease" ? /^([1-9]|[1-5]\d)$/.test(value) : value in ANSWERS[topic]);

// ---- lines ----

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const N = `\\d+(?:\\.\\d)?|${Object.keys(WORDS).join("|")}`;
const toNumber = (s: string) => WORDS[s.toLowerCase()] ?? Number(s);

// One thing said at a time: a line, a bullet or a sentence.
export function linesOf(text: string): string[] {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\u00a0/g, " ")
    .split(/\n|(?<=\d\.)\s+(?=[A-Z])|[•●▪■◆✓✔✅*|;]+|(?<=[a-z)%][.!?])\s+(?=\S)|(?<=\S)\s+-\s+(?=[A-Z])|\s{3,}/)
    .map(l => l.replace(/\s+/g, " ").replace(/^[\s\-:,.]+|[\s\-:,]+$/g, ""))
    .filter(l => /[a-z0-9]/i.test(l));
}
const quoted = (line: string, at = 0) => {
  if (line.length <= 180) return line;
  const from = Math.max(0, Math.min(at - 60, line.length - 180));
  return `${from ? "…" : ""}${line.slice(from, from + 180).trim()}${from + 180 < line.length ? "…" : ""}`;
};

// ---- the rules: what a line says about a topic, the first that matches ----

type Rule = [value: string, says: RegExp, unless?: RegExp];
const SOME = "(?:hot water|water|heat(?:ing)?|gas|hydro|electricity|internet|wi-?fi|cable|garbage|sewer|strata fees?|city utilities)";

const RULES: Record<Exclude<Topic, "lease" | "kind">, Rule[]> = {
  utilities: [
    ["all", /(?<!\bnot )(?<!n't )\binclud(?:es?|ing)\s+(?:all\s+|the\s+)?utilit/i, /\bexcept|\bexclud|\bbut not|\bnot includ/i],
    ["some", new RegExp(`utilit\\w*[^.]{0,30}\\b(?:not included|extra|excluded)[^.]{0,30}(?:except|but)[^.]{0,20}${SOME}|(?:except|excluding|other than|but not|plus)\\s+(?:for\\s+)?(?:the\\s+)?${SOME}[^.]{0,30}|${SOME}[^.]{0,40}\\bincluded\\b[^.]{0,60}\\b(?:extra|not included|tenants? (?:pays?|to pay))`, "i"), /^(?!.*(utilit|includ))/i],
    ["extra", new RegExp(`utilit\\w*[^.]{0,40}\\b(?:not\\s+(?:be\\s+)?incl|extra\\b|excluded|exclusive|not covered|by (?:the )?tenants?|(?:at|on) tenants?|paid by (?:the )?tenant)|utilit\\w*\\s*(?:are |is )?(?:shared|split|separate)|\\bshared utilit|(?:not incl\\w*|exclud\\w*|exclusive of|without)\\s+(?:\\w+\\s+){0,3}utilit|(?:\\+|\\bplus\\b|\\band\\b)\\s*(?:avg\\.?|average|approx\\.?|about|~)?\\s*(?:\\$?\\d+\\s*%?\\s*)?(?:of\\s+)?(?:the\\s+|all\\s+|shared\\s+)?utilit|\\d+\\s*%\\s*(?:of\\s+)?(?:the\\s+|all\\s+|total\\s+|house\\s+)?(?:utilit|hydro|bills)|utilit\\w*\\s*[:(-]*\\s*\\d+\\s*%|(?:additional|extra|flat|monthly)\\s+utilit\\w*\\s+(?:fee|cost|charge)|tenants?\\b[^.]{0,30}\\b(?:pays?|paying|responsible|covers?|reimburses?)\\b[^.]{0,50}(?:utilit|hydro|electric|gas\\b)|utilit\\w*[^.]{0,12}(?:tenant'?s? (?:pays?|responsib))|\\b(?:hydro|electricity|heat|gas|water)\\b[^.]{0,30}\\b(?:extra|not included)`, "i"), /(parking|storage)[^.]{0,20}extra|utility (?:room|station|closet|sink|area)/i],
    ["some", new RegExp(`utilit\\w*\\s+included\\s*[:(]\\s*(?!yes|all)\\w|(?:some|partial|water (?:&|and) city) utilities`, "i")],
    ["all", /\ball utilit\w*[^.]{0,20}\bincl|utilit\w*[^.]{0,70}\b(?:are|is) (?:all )?included|utilit\w*\s*(?:\w+\s+){0,3}incl(?!usions)|incl\w*\s+(?:of\s+)?(?:all\s+|the\s+)?utilit|utilit\w*\s*:\s*(?:yes|incl)/i, /\bnot\b|n't|\bpartial|\bexcept|\bexclud/i],
    ["some", new RegExp(`${SOME}[^.]{0,40}\\bincluded\\b|\\binclud(?:es?|ing)\\s*:?\\s*(?:the\\s+)?(?:\\w+,?\\s+){0,3}${SOME}\\b|\\bfree ${SOME}`, "i"), /\bnot\b|heater|heated|water(?:front|proof)|gas (?:stove|range|fireplace|cook)|heat pump/i],
  ],
  laundry: [
    ["none", /\bno (?:in-?suite |on-?site )?(?:laundry|washer)|\blaundromat (?:nearby|across|close)/i],
    ["shared", /\b(?:shared?|sharing|common|coin|communal|card)\b[^.]{0,25}\b(?:laundry|washer|w\/d)|\b(?:laundry|washer|w\/d)\b[^.,]{0,35}\b(?:shared?\b|in (?:the )?(?:building|bldg)|on[- ]?site|coin|common area|communal)|\bin[- ]building laundry|laundry (?:room|facilit\w+) (?:in|on) (?:the )?(?:building|each|every|ground|main floor of the building)/i, /\b(?:not|no|never|without)\b[^.]{0,12}shar/i],
    ["suite", /\b(?:in|en)[- ]?(?:suite|unit|house|home)\b[^.]{0,20}\b(?:laundry|washer|w\/?d\b|dryer)|\b(?:laundry|washer|dryer|w\/d)\b[^.]{0,35}\b(?:in|inside)[- ]?(?:the |your )?(?:suite|unit|home|house)\b|\b(?:private|own|personal|separate|full[- ]size\w*|brand new|new)\s+(?:\w+\s+)?(?:laundry|washer)|\bwasher\s*(?:and|&|\/|,|\+)?\s*dryer|\bwashing machine/i],
  ],
  parking: [
    ["extra", /\b(?:stall|garage)\b[^.]{0,20}\$\s?\d+|\bparking\b[^.]{0,45}(?:\$\s?\d+|\bextra\b|\badditional (?:fee|cost|charge)|\bfor (?:a |an )?(?:\w+ )?(?:fee|rent)|\bmonthly fee|\bnot included|\bavailable (?:to|for) rent|\bupon request)|\b(?:paid|rent(?:al|ed)?) parking/i, /\b(?:second|2nd|another|extra|additional)\s+(?:parking|stall|spot|car|vehicle)|\bextra parking|street/i],
    ["none", /\bno (?:\w+ )?parking\b|\bparking\s*:\s*(?:no|none|n\/a)\b|\bparking (?:is )?not (?:available|provided)/i, /no parking (?:fee|issue|problem)|street/i],
    ["included", /\bparking\b[^.]{0,25}\bincl|\bincl\w*[^.]{0,45}\b(?:parking|garage)|\b(?:\d+|one|two|three|single|double|triple)\s*(?:x\s*)?(?:-|\s)?(?:\w+[- ]){0,3}(?:parking|garage|carport|stalls?\b)|\b(?:attached|detached|private|secured?|underground|covered|assigned|reserved|designated|off[- ]street|gated|own|garage|tandem)\s+(?:\w+\s+)?(?:parking|garage)|\bparking\s*(?:stalls?|spots?|spaces?)?\s*[:(-]\s*(?:\d|one|two|yes|garage|carport|driveway|underground)|\bcarport\b|\bgarage\b|\bdriveway\b|\bparking (?:stall|spot|space|pad)s?\b/i, /\bno\b[^.]{0,10}(?:parking|garage)|garage (?:is )?(?:not|rented|excluded|suite)|not includ|minutes?\b|\bpark\b|garage door/i],
    ["street", /\bstreet\b[^.]{0,12}\bparking|\bparking\b[^.]{0,25}\bstreet\b/i],
  ],
  pets: [
    ["ask", /\b(?:pets?|dogs?|cats?)\b[^.]{0,45}\b(?:negotiable|approv\w+|upon|case[- ]by|considered|consider|may be|restrict\w*|on request|discuss\w*|conditions?|landlord'?s?\b|deposit)|\b(?:one|1|small)\s+(?:\w+\s+)?(?:pet|dog|cat)s?\b|\bno (?:dogs|cats)\b[^.]{0,15}\b(?:cats?|dogs?)\b[^.]{0,8}\b(?:ok|welcome|allowed)|\bno pets? (?:without|unless)/i, /\bno pets?\b(?! (?:without|unless))|pet (?:food|store|shop|spa)|allerg/i],
    ["no", /\bno\s+(?:\w+\s*(?:,|\/|or|and|&)\s*){0,3}(?:pets?|animals|dogs?|cats?)\b|\bpets?\b[^.]{0,15}\b(?:not|no|aren't|isn't|sorry)\b|\bpets?\s*:\s*n\b|\bpet[- ]free|\bwithout pets|\bnon[- ]?pets?/i, /\bno pet (?:fee|deposit|rent|restrict)|\bno smoking\b.{0,5}\bpets? (?:ok|okay|welcome)/i],
    ["ok", /\bpets?\b[^.]{0,20}\b(?:ok|okay|allowed|welcomed?|permitted|accepted|yes)\b|\bpet[- ]friendly|\b(?:cats?|dogs?)\b[^.]{0,15}\b(?:ok|okay|allowed|welcome|friendly)\b|\b(?:allows?|welcomes?|accepts?) (?:pets|cats|dogs)/i, /\bno smoking\b.{0,5}\bpets? (?:ok|okay|welcome)/i],
  ],
  furnished: [
    ["either", /\bfurnished\s*(?:or|\/|and)\s*un-?furnished|\bun-?furnished\s*(?:or|\/)\s*furnished|\b(?:can|could|may) (?:be|come|also be)\b[^.]{0,25}\b(?:un)?-?furnished|\bfurnish\w*[^.]{0,15}\b(?:option|available (?:up)?on request|negotiable|if (?:needed|wanted|required))|\bfurniture[^.]{0,20}(?:negotiable|optional|can be (?:removed|provided))/i],
    ["partly", /\b(?:partial\w*|semi|lightly|partly)[- ]?furnish/i],
    ["no", /\bun-?furnished|\bnot furnished|\bfurnish\w*\s*:\s*(?:no?\b|un)|\bfurniture\s*:\s*no|\bno furniture|\bwithout furniture/i],
    ["yes", /\bfurnished\b|\bfurnish\w*\s*:\s*y|\bcomes with (?:all )?(?:the )?furniture/i, /\b(?:newly|well|beautifully|tastefully)? ?furnished (?:lobby|lounge|gym|rooftop|common|patio)/i],
  ],
};

// Brought up at all. If it isn't, the posting doesn't say, and there's nothing to ask about.
const HINTS: Record<Topic, RegExp> = {
  kind: /\bbasement|\b(?:upper|lower|main|ground|top)[- ](?:level|floor|suite|unit)|\bcoach house|\blane ?way|\bin-law|\bgarden suite/i,
  utilities: /\butilit|\bhydro\b|\belectricity\b|\binternet\b|\bwi-?fi\b|\bheat(?:ing)? (?:is|and|&|included)/i,
  laundry: /\blaundry|\bwasher|\bdryer|\bw\/d\b/i,
  parking: /\bparking|\bgarage|\bcarport|\bstalls?\b/i,
  pets: /\bpets?\b|\bdogs?\b|\bcats?\b|\banimals?\b/i,
  furnished: /\bfurnish|\bfurniture/i,
  lease: /\b(?:lease|term|stay|contract)\b.*(?:\byears?\b|\bmonths?\b|\b20\d\d)|\b(?:years?|months?)\b.*\b(?:lease|term|stay|contract)\b/i,
};

const NOT_A_LEASE = /deposit|\bfree\b|school|\$|\blong[- ]?term\b|leasing/i;

// A lease in months. "1 year, then month to month" is a year.
function leasesIn(line: string): number[] {
  if (!/lease|term|minimum|\bmin\b|rental period|contract|tenancy|month[- ]to[- ]month/i.test(line) || /\bno (?:short|long)[- ]?term|deposit|notice|incentive|free rent|months? free/i.test(line)) return [];
  // "five to six months" is two answers
  const found = [...line.matchAll(new RegExp(`\\b(?:(${N})\\s*(?:-|to|or)\\s*)?(${N})\\s*\\+?[- ]*(year|yr|month|mth|mo)s?\\b`, "gi"))].flatMap(([, low, n, unit]) => [low, n].filter(Boolean).map(x => toNumber(x) * (/^y/i.test(unit) ? 12 : 1)));
  if (/\bannual lease|\byearly lease|\b(?:one|1|a)[- ]year\b/i.test(line)) found.push(12);
  return found.length ? [...new Set(found)].filter(n => n >= 1 && n <= 60 && Number.isInteger(n)) : /month[- ]to[- ]month/i.test(line) ? [1] : [];
}

const KIND: [string, RegExp][] = [
  ["room", /\b(?:private |furnished |single |master |primary )?room (?:for rent|available)|\b(?:private|single|one|1) (?:bed)?room in (?:a|an|our|my) (?:\w+ )?(?:shared|\d)|\broom ?mates? (?:wanted|needed)|\bshared (?:house|home|apartment|accommodation)\b/i],
  ["coach", /\b(?:coach|carriage|lane) ?(?:way )?(?:house|home)\b|\blaneway\b/i],
  ["basement", /basement\b|\b(?:lower|ground|garden)[- ](?:level |floor )?(?:suite|unit|apartment)\b|\bgarden level\b/i],
  ["upper", /\b(?:upper|main)[- ]*(?:(?:\d|two)\s+)?(?:floors?|levels?)?\s*(?:suite|unit|floors?|levels?|of (?:a|the|this)\b.{0,20}\b(?:house|home|duplex))\b|\btop (?:(?:\d|two) )?(?:floors?|levels?) of\b.{0,25}\b(?:house|home|duplex)|\bupper (?:house|duplex|home)\b/i],
  ["townhouse", /\btown ?(?:house|home)|\brow ?(?:house|home)/i],
  ["duplex", /\b(?:half |1\/2 )?(?:duplex|triplex|fourplex)\b/i],
  ["house", /\b(?:whole|entire|detached|single[- ]family|character|family|executive|heritage|custom)\s+(?:\w+\s+)?(?:house|home)\b|\bhouse\b/i],
  ["apartment", /\bapartment|\bcondo|\bpenthouse|\bloft\b/i],
];
// "The basement is rented separately" is about somebody else's home.
const ELSE = /\brented|separately|\btenant|occupied|not included|excluded|another|other (?:unit|suite)|neighbou?r|access(?:ible)? to|\bstorage|\bwith (?:a |an |in-?law|own)|fully finished|finished basement|unfinished|rec(?:reation)? room|open house|house rules|warehouse|powerhouse|house(?:hold)?s? of/i;

function kindIn(title: string, lines: string[], form?: string): { value: string; quote: string | null; by: Fact["by"] } | "open" | null {
  const named = KIND.find(([v, re]) => re.test(title.replace(/open house/gi, "")) && !(v === "upper" && form === "apartment"));
  if (named?.[0] === "upper" && /\bor (?:the )?(?:whole|entire)/i.test(title)) return "open";
  // only a part of a house matters enough to look for further down
  const parts = ["room", "coach", "basement", "upper"];
  if (named && parts.includes(named[0])) return { value: named[0], quote: title, by: "words" };
  const inside = lines.flatMap(line => {
    if (ELSE.test(line)) return [];
    const k = KIND.find(([v, re]) => parts.includes(v) && re.test(line));
    // a floor plan says "main floor", and so does nearly every house
    const sure = k && (k[0] === "upper" ? /\b(?:upper|main)[- ](?:level |floor )?(?:suite|unit)\b|\b(?:upper|main|top)\b.{0,20}\bof (?:a|the|this)\b.{0,20}\b(?:house|home|duplex)|main part of the house/i.test(line) : k[0] === "room" ? /\broom (?:for rent|in a shared)|room ?mates? wanted/i.test(line) : k[0] === "basement" ? /\b(?:basement|lower|ground|garden)[- ](?:level |floor )?(?:suite|unit|apartment)\b/i.test(line) : true);
    return k && sure ? [{ value: k[0], quote: quoted(line) }] : [];
  });
  const values = [...new Set(inside.map(i => i.value))];
  // "a whole house" up top and a suite further down don't agree
  if (values.length > 1 || (values.length && named)) return "open";
  if (values.length) return { ...inside[0], by: "words" };
  if (form === "basement" || form === "coach" || !named) return form ? { value: form, quote: null, by: "site" } : null;
  return { value: named[0], quote: title, by: "words" };
}

// ---- who it's for ----

const WHO: [string, RegExp][] = [
  ["no groups", /\bno (?:\w+ )?(?:groups?|room ?mates?|sharing|shared? (?:rentals?|accommodation))\b|\bnot (?:suitable|ideal|available) for (?:groups?|room ?mates?|sharing|students?)|\bno (?:group|share) rental/i],
  ["families only", /\b(?:single )?famil(?:y|ies) only|\bonly (?:for |to )?(?:a |one )?(?:single )?famil(?:y|ies)|\bone family\b/i],
  ["no students", /\bno students?\b/i],
  ["women only", /\b(?:females?|women|ladies|girls?) only|\bonly (?:females?|women|ladies)/i],
  ["students only", /\bstudents? only|\bonly students?/i],
  ["groups welcome", /\b(?:groups?|room ?mates?|sharers?|students?)\b[^.]{0,12}\b(?:ok|okay|welcome|accepted|friendly)|\bideal for (?:groups?|room ?mates?|students?|shared living)|\b(?:or|for) shared living/i],
];
function whoIn(lines: string[]): Check[] {
  const found = new Map<string, string>();
  for (const line of lines) {
    for (const [says, re] of WHO) if (re.test(line) && !found.has(says)) found.set(says, quoted(line));
    const most = line.match(new RegExp(`\\bmax(?:imum)?\\.?\\s*(?:of\\s+|number of\\s+)?(${N})\\s*(?:occupants?|people|persons?|tenants?|adults?|ppl)|\\bmax(?:imum)?\\.?\\s*(?:number of\\s+)?(?:occupants?|occupancy|people|persons?|tenants?)\\s*(?:is|of)?\\s*[:-]?\\s*(${N})\\b|\\b(${N})\\s*(?:occupants?|people|persons?|adults?)\\s*max`, "i"));
    const n = most && toNumber(most[1] ?? most[2] ?? most[3]);
    if (n && ![...found.keys()].some(k => k.endsWith("at most"))) found.set(`${n} people at most`, quoted(line));
  }
  return [...found].map(([says, quote]) => ({ says, quote }));
}
export const NO_GROUPS = ["no groups", "families only"];

// ---- worth checking ----

// How many it says there are. The title, then a line that's a label, then the
// rest when it only ever says one number. null: no telling.
function countIn(title: string, lines: string[], what: "bed" | "bath"): { said: number[]; den: boolean; quote: string } | null {
  const unit = what === "bed" ? "(?:bed ?rooms?|beds?|bdrms?|bd(?:rm)?s?|brs?)" : "(?:(?:full |half )?bath ?rooms?|(?:full |half )?baths?|ba)";
  const before = new RegExp(`(?<![\\d.$/-])\\b(${N})\\s*-?\\s*${unit}(?![a-z])`, "gi");
  const label = new RegExp(`^(?:number of )?${what === "bed" ? "bed ?(?:rooms?|s)?" : "(?:full )?bath ?(?:rooms?|s)?"}\\s*[:=-]\\s*(\\d+(?:\\.\\d)?)`, "i");
  const DEN = /\+\s*(?:\d\s*)?(?:den|office|flex)|\b(?:and|plus|with|&)\s+(?:a\s+|1\s+|one\s+|large\s+)?(?:den|office)\b|\b\d\s?den\b/i;
  const range = /\d\s*(?:-|to|,|&|and|or|\/)\s*\d\s*-?\s*(?:bed|br|bd)/i;
  const read = (line: string) => (range.test(line) ? [] : [...line.matchAll(before)].map(m => toNumber(m[1])));
  const from = (line: string, said: number[]) => ({ said, den: DEN.test(line), quote: quoted(line) });
  if (read(title).length) return from(title, read(title));
  const labelled = lines.find(l => label.test(l));
  if (labelled) return from(labelled, [Number(labelled.match(label)![1])]);
  // further down it can be about one floor, or the suite below
  const rest = lines.filter(l => new RegExp(what === "bed" ? "bed ?room|\\bbdrm|\\d ?br\\b" : "bath ?room|\\bbaths?\\b", "i").test(l));
  if (rest.some(l => !read(l).length || /\bfloor|\blevel|stairs|\bsuite|\bupper|\blower|\bhall|\beach\b|\bplus\b/i.test(l))) return null;
  const all = [...new Set(rest.flatMap(read))];
  return all.length === 1 ? { ...from(rest[0], all), den: rest.some(l => DEN.test(l)) } : null;
}

const MONTHLY = /\$\s?(\d{1,2},?\d{3})(?:\.00)?(?!\d)[^.\d$]{0,12}(?:\/\s*(?:mo|month)|per month|monthly|a month|\/m\b)|\b(?:monthly )?rent\b\s*(?:is|price|amount)?\s*[:=-]?\s*\$\s?(\d{1,2},?\d{3})(?!\d)/gi;
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const plain = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

const RED: [string, RegExp][] = [
  ["asks to be paid in a way you can't get back", /\bwestern union|\bmoney ?gram|\bwire transfer|\bgift cards?|\bbitcoin|\bcrypto/i],
  ["asks for money before you've seen it", /\b(?:deposit|payment|pay|e-?transfer)\b[^.]{0,50}\b(?:before|prior to|to (?:book|schedule|arrange|secure|reserve))\b[^.]{0,20}\b(?:viewings?|showings?|seeing|tours?)\b/i],
  ["the owner says they're away", /\b(?:i am|i'm|we are|we're|owner is|currently)\b[^.]{0,20}\b(?:out of (?:the )?(?:country|town|province)|outside (?:of )?canada|overseas|abroad)|\bkeys?\b[^.]{0,30}\b(?:mail|courier|ship|sent)/i],
  ["has an application fee, which BC doesn't allow", /\b(?:application|processing|viewing) fee/i],
  ["a den may be counted as a bedroom", /\b(?:den|office|living room|solarium|dining room)\b[^.]{0,45}\b(?:as|into|be)\b[^.]{0,20}\b(?:\d\w* |second |third |fourth |extra |another )?bedroom\b|\bbedrooms?\b[^.]{0,25}\b(?:no|without)(?: a)? (?:window|closet)/i],
];
const NOT_RED = /\b(?:no|not|never|without|don't)\b[^.]{0,60}\b(?:application|processing) fee|\bnever (?:send|pay|wire)|\bdo not (?:send|pay|wire)|\bbeware|\bscam/i;
const FULL_DEPOSIT = /\b(?:security|damage) deposit\b[^.\d]{0,20}\b(?:one|1|a|full)(?: full)?[- ]months?\b|\b(?:one|1|full)(?: full)?[- ]months?(?:'s?|s')?(?: rent)?\s*(?:as |for )?(?:a |the )?(?:security|damage) deposit/i;

// When the form and the words differ in a way that costs something.
const MATTERS: Partial<Record<Topic, string[]>> = {
  utilities: ["all some", "all extra", "some extra"],
  laundry: ["suite shared", "suite none", "shared none"],
  parking: ["included extra", "included street", "included none"],
  pets: ["ok no", "no ok"],
  furnished: ["yes no"],
};

type Posting = { title: string; body: string; price: number | null; beds: number | null; baths: number | null; form?: Form | null };

export function readPosting({ title, body, price, beds, baths, form }: Posting): Reading {
  const lines = linesOf(body);
  const all = [...linesOf(title), ...lines];
  const facts: Fact[] = [];
  const checks: Check[] = [];
  const open: Topic[] = [];

  const settle = (topic: Topic, said: { value: string; quote: string }[]) => {
    const values = [...new Set(said.map(s => s.value))];
    const site = form?.[topic];
    if (values.length > 1) return void open.push(topic);
    if (!values.length) {
      if (site) facts.push({ topic, value: site, quote: null, by: "site" });
      else if (all.some(l => HINTS[topic].test(l) && !(topic === "lease" && NOT_A_LEASE.test(l)))) open.push(topic);
      return;
    }
    const fact: Fact = { topic, ...said[0], by: "words" };
    facts.push(fact);
    if (site && MATTERS[topic]?.includes(`${site} ${fact.value}`)) checks.push({ says: `${TOPIC_NAMES[topic]}: the form says ${sayFact({ topic, value: site })}, the posting says ${sayFact(fact)}`, quote: fact.quote });
  };

  const kind = kindIn(title, lines, form?.kind);
  if (kind === "open") open.push("kind");
  else if (kind) facts.push({ topic: "kind", ...kind });

  for (const [topic, rules] of Object.entries(RULES) as [Exclude<Topic, "lease" | "kind">, Rule[]][]) {
    const said = all.flatMap(line => {
      const rule = rules.find(([, re, unless]) => re.test(line) && !unless?.test(line));
      return rule ? [{ value: rule[0], quote: quoted(line, line.search(rule[1])) }] : [];
    });
    const has = (v: string) => said.some(s => s.value === v);
    const only = (...keep: string[]) => said.filter(s => keep.includes(s.value));
    // ones that go together
    const butNot = said.find(s => s.value === "some" && /\bexcept|\bexclud|\bbut not|\bother than/i.test(s.quote));
    if (topic === "utilities" && butNot) settle(topic, [butNot]);
    else if (topic === "utilities" && has("some") && !has("all")) settle(topic, only("some"));
    else if (topic === "parking" && has("included") && !has("extra") && !has("none")) settle(topic, only("included"));
    else if (topic === "parking" && has("extra") && !has("included")) settle(topic, only("extra"));
    else if (topic === "parking" && has("street") && has("none")) settle(topic, only("street"));
    else if (topic === "pets" && has("ask") && !has("no")) settle(topic, only("ask"));
    else if (topic === "furnished" && has("either")) settle(topic, only("either"));
    else if (topic === "furnished" && has("partly") && !has("no")) settle(topic, only("partly"));
    else settle(topic, said);
  }
  settle("lease", all.flatMap(line => leasesIn(line).map(n => ({ value: String(n), quote: quoted(line) }))).filter((l, _, list) => l.value !== "1" || list.every(o => o.value === "1")));

  const bedsSaid = countIn(title, lines, "bed");
  if (bedsSaid && beds !== null) {
    const most = Math.max(...bedsSaid.said);
    if (bedsSaid.den && beds === most + 1) checks.push({ says: `one of the ${beds} bedrooms is a den`, quote: bedsSaid.quote });
    else if (!bedsSaid.said.includes(beds) && bedsSaid.said.reduce((a, b) => a + b, 0) !== beds) checks.push({ says: `the form says ${plain(beds, "bedroom")}, the posting says ${most}`, quote: bedsSaid.quote });
  }
  const bathsSaid = countIn(title, lines, "bath");
  if (bathsSaid && baths !== null && bathsSaid.said.length === 1 && bathsSaid.said[0] !== baths && !/\bhalf\b|powder/i.test(bathsSaid.quote))
    checks.push({ says: `the form says ${plain(baths, "bathroom")}, the posting says ${bathsSaid.said[0]}`, quote: bathsSaid.quote });

  const rents = all.flatMap(line =>
    /parking|deposit|storage|locker|utilit|insurance|pet\b|market|worth|value|save|was\b|income|earn/i.test(line) ? [] : [...line.matchAll(MONTHLY)].map(m => ({ rent: Number((m[1] ?? m[2]).replace(",", "")), quote: quoted(line, m.index) })),
  );
  if (price && rents.length && rents.every(r => Math.abs(r.rent - price) > price * 0.01)) checks.push({ says: `the posting says ${money(rents[0].rent)} a month`, quote: rents[0].quote });

  for (const [says, re] of RED) {
    const line = all.find(l => re.test(l) && !NOT_RED.test(l));
    if (line && !(says.startsWith("a den") && checks.some(c => c.says.endsWith("is a den")))) checks.push({ says, quote: quoted(line, line.search(re)) });
  }
  const deposit = all.find(l => FULL_DEPOSIT.test(l) && !/\bhalf\b|1\/2|0\.5|½|50%/i.test(l));
  if (deposit) checks.push({ says: "asks for a month's deposit. The most BC allows is half", quote: quoted(deposit) });

  return { facts: inOrder(facts), who: whoIn(all), checks, open };
}
export const inOrder = (facts: Fact[]) => [...facts].sort((a, b) => TOPICS.indexOf(a.topic) - TOPICS.indexOf(b.topic));

// ---- Claude's answers ----

const squeeze = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u2010-\u2015]/g, "-").replace(/[^a-z0-9$%.']+/g, " ").trim();

// Only an answer that was asked for, is one of the choices, and quotes words
// that really are in the posting.
export function checkAnswers(asked: Topic[], answers: { topic: string; value: string; quote: string }[], posting: Pick<Posting, "title" | "body">): Fact[] {
  const text = squeeze(`${posting.title}\n${posting.body}`);
  return asked.flatMap((topic): Fact[] => {
    const a = answers.find(x => x.topic === topic);
    if (!a || !isAnswer(topic, a.value)) return [];
    const quote = squeeze(a.quote);
    return quote.length >= 4 && text.includes(quote) ? [{ topic, value: a.value, quote: quoted(a.quote.trim()), by: "claude" }] : [];
  });
}

// Every posting of a home, as one. The first that settles something says it.
export function together(readings: Reading[]): Omit<Reading, "open"> {
  const first = <T,>(list: T[], key: (t: T) => string) => list.filter((t, i) => list.findIndex(o => key(o) === key(t)) === i);
  return {
    facts: inOrder(first(readings.flatMap(r => r.facts), f => f.topic)),
    who: first(readings.flatMap(r => r.who), c => c.says),
    checks: first(readings.flatMap(r => r.checks), c => c.says),
  };
}

// What to ask whoever's renting it out, the things that matter most first.
const QUESTIONS: [Topic, string][] = [
  ["utilities", "Are utilities included in the rent?"],
  ["lease", "How long is the lease?"],
  ["laundry", "Is there laundry in the suite?"],
  ["parking", "Does it come with parking?"],
];
export function questionsFor({ facts, checks, availableOn }: { facts: Fact[]; checks: Check[]; availableOn: string | null }): string[] {
  return [
    ...(availableOn ? [] : ["When is it available?"]),
    ...(checks.some(c => /\bden\b/.test(c.says)) ? ["Is one of the bedrooms a den?"] : []),
    ...QUESTIONS.filter(([topic]) => !facts.some(f => f.topic === topic)).map(([, q]) => q),
  ].slice(0, 3);
}
// What a posting leaves out, and what it brings up without making clear.
export type Missing = { topic: Topic; unclear: boolean };
export function missingFrom(facts: Fact[], open: Topic[]): Missing[] {
  const asked = QUESTIONS.map(([topic]) => topic);
  return TOPICS.filter(x => (asked.includes(x) || open.includes(x)) && !facts.some(f => f.topic === x)).map(topic => ({ topic, unclear: open.includes(topic) }));
}
