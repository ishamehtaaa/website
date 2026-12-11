// A whole string that's an http(s) link: what becomes a link card, a bookshelf
// link, or a clickable URL. Anything else (javascript:, data:, …) stays text.
export const isHttpUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());
