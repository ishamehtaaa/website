// Getting in touch about a home in the sheet: who to ask for, the ways to
// reach them, and a first message to check over before it goes anywhere.
import type { SheetNotes } from "./sheet.ts";

export type Phone = { shown: string; call: string | null; text: string | null };

export const toContact = (s: SheetNotes | null) => /^to contact/i.test(s?.status ?? "");

// "Rick Chen, Some Realty" is Rick. A company on its own is nobody by name.
export function firstName(contact = ""): string | null {
  const m = contact.match(/^\s*([A-Z][\w'-]+)(?:\s+[A-Z][\w'-]*\.?){0,2}\s*(?:,|\(via\b)/);
  return m && !/\b(the|property|properties|manager|leasing|rentals?|realty|team|office|homes?|group|management|living|apartments?)\b/i.test(m[0]) ? m[1] : null;
}

export const emailsIn = (text = "") => [...new Set(text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [])];

// Every number in a cell: "604-555-0100 (text only) / 844-555-0101 ext 12".
// Toll-free ones can't be texted.
export function phonesIn(cell = ""): Phone[] {
  return [...cell.matchAll(/(?:\+?1[\s.-]?)?\(?(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})(?!\d)(?:\s*(?:ext\.?|x)\s*(\d+))?([^/;\d]*)/gi)].map(([, a, b, c, ext, said]) => {
    const number = `+1${a}${b}${c}`;
    return {
      shown: `${a}-${b}-${c}${ext ? ` ext ${ext}` : ""}`,
      call: /text only/i.test(said) ? null : `tel:${number}${ext ? `,,${ext}` : ""}`,
      text: ext || /call only|no text/i.test(said) || /^8(00|33|44|55|66|77|88)$/.test(a) ? null : number,
    };
  });
}

type Home = { called: string; sheet: SheetNotes; url: string | null };

// The place as you'd say it: no unit notes, no "XXXX" for a number.
const placeOf = (called: string) => called.replace(/\([^)]*\)/g, " ").replace(/^\s*(?:near|x{2,})\s+/i, "").replace(/\s+/g, " ").trim();

export function firstMessage({ called, sheet, url }: Home, moveIn: string | null, today: string) {
  const place = placeOf(called);
  const name = firstName(sheet.contact);
  const when = moveIn && moveIn > today ? new Date(`${moveIn}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : null;
  const ask = `I saw your listing for ${place} and I'm interested. Is it still available? If it is, when could we come see it?`;
  const move = when && `We're hoping to move in by ${when}.`;
  return {
    subject: `Rental at ${place}`,
    body: [name ? `Hi ${name},` : "Hi,", ask, move, url, "Thanks!"].filter(Boolean).join("\n\n"),
    short: [name ? `Hi ${name}!` : "Hi!", ask, move].filter(Boolean).join(" "),
  };
}

type Message = ReturnType<typeof firstMessage>;
export const mailTo = (to: string, m: Message) => `mailto:${encodeURIComponent(to).replace("%40", "@")}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body.replaceAll("\n", "\r\n"))}`;
export const gmailTo = (to: string, m: Message) => `https://mail.google.com/mail/?${new URLSearchParams({ view: "cm", fs: "1", to, su: m.subject, body: m.body })}`;
export const smsTo = (number: string, m: Message) => `sms:${number}?&body=${encodeURIComponent(m.short)}`;
