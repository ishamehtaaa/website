// Small bits of wording, for server and browser code alike.

// "1 thing", "3 things"
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// At most `max` characters, cut at a word with "…" when it's longer.
export const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max).replace(/\s+\S*$/, "") + "…" : text;

// Class names, leaving out the ones that don't apply.
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
