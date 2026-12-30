// What a posting's own words say that its form left blank: when it's free, and
// whether it's only for a while.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// whole months only, and "may" only with a day ("availability may change")
const MONTH = "(?:(jan|feb|mar|apr|may(?=\\s+\\d)|jun|jul|aug|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|t|tember|ober|ember)?(?![a-z])\\.?)";
const DATE = `${MONTH}(?:\\s+(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?)?(?:,?\\s*(20\\d\\d))?`;
const DAY = 86_400_000;

// A day from its words. With no year, it's the one closest to when it was said.
function dayFrom([month, date, year]: (string | undefined)[], said: string): string | null {
  const m = MONTHS.indexOf(month!.toLowerCase());
  const at = (y: number) => Date.UTC(y, m, Number(date ?? 1));
  const near = Date.parse(said);
  const thisYear = Number(said.slice(0, 4));
  const y = year ? Number(year) : [thisYear - 1, thisYear, thisYear + 1].sort((a, b) => Math.abs(at(a) - near) - Math.abs(at(b) - near))[0];
  const day = new Date(at(y));
  return day.getUTCMonth() === m ? day.toISOString().slice(0, 10) : null;
}

const FREE = new RegExp(
  `\\b(?:avail(?:able|ability)?|vacant|move[- ]?in(?: date)?|possession)\\b[\\s:：*–-]*(?:(?:from|on|for|starting|as of|is|date)\\b[\\s:：]*)?(?:(now|immediate(?:ly)?|right away|today)\\b|${DATE}\\b)`,
  "i",
);

// The day a posting says it's free, or null. "Available now" is the day it was
// said (YYYY-MM-DD).
export function freeFrom(text: string, said: string): string | null {
  const m = text.match(FREE);
  if (!m) return null;
  return m[1] ? said : dayFrom(m.slice(2), said);
}

// "No short term rentals" is about Airbnb, so short term alone isn't enough.
const SHORT = [
  /\bno[- ]+long[- ]?term/i,
  /\blong[- ]?term (?:(?:lease|rental|stay|tenanc)\w* )?(?:is |are )?(?:not|un)\s?(?:available|offered|possible)/i,
  /\bshort[- ]?term (?:(?:lease|rental|stay|sublet)s? )?only\b/i,
  /\bonly (?:for )?short[- ]?term\b/i,
  /\blimited[- ]term (?:lease|rental)/i,
  /\btemporary (?:lease|rental|housing|accommodation)/i,
  /\b[1-9][- ]months? (?:only|max(?:imum)?)\b/i,
  new RegExp(`\\b(?:to|until|till|thru|through)\\s+${DATE}\\s+only\\b`, "i"),
];
const ENDS = new RegExp(`\\b(?:fixed|lease)[- ]?term (?:lease )?(?:through|thru|until|till|to|ending|ends)\\s+${DATE}`, "i");

// Only for a while: it says so, or its lease ends within 10 months.
export function shortTerm(title: string, body: string, said: string): boolean {
  if (/(?<!\bno )\bsub-?(?:let|lease)\b/i.test(title)) return true;
  const text = `${title}\n${body}`;
  if (SHORT.some(re => re.test(text))) return true;
  const ends = text.match(ENDS);
  const day = ends && dayFrom(ends.slice(1), said);
  return !!day && Date.parse(day) - Date.parse(said) < 300 * DAY;
}
