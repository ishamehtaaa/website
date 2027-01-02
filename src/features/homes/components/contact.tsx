"use client";
import type { ComponentProps } from "react";
import { flash } from "@/components/flash";
import { Out } from "@/components/out";
import { copyText } from "@/components/share-link";
import { emailsIn, firstMessage, firstName, gmailTo, mailTo, once, phonesIn, smsTo, toContact } from "@/features/homes/lib/contact";
import type { HomeView } from "@/features/homes/server/homes";
import { usePopover } from "@/lib/hooks";

type Props = { home: HomeView; moveIn: string | null; today: string };

// Where things are with a home from the sheet: "To contact Rick", "Viewing booked".
function stageOf({ sheet, passed }: HomeView) {
  const name = !passed && toContact(sheet) && firstName(sheet?.contact);
  return [sheet?.status || (passed ? "" : "contact"), name].filter(Boolean).join(" ");
}
const about = ({ sheet }: HomeView) => [sheet?.who, sheet?.viewing].filter(Boolean).join(" · ");

// From the sheet, or a posting that says how to reach them.
export const canReach = (h: HomeView) => !h.passed && (h.sheet !== null || h.reach.phones.length + h.reach.emails.length > 0);

// The home, in a message: its address, or "the 3 bed in Fairview".
function askingAbout(h: HomeView) {
  if (h.called) return { called: h.called };
  if (h.address && /^\d+ /.test(h.address)) return { called: h.address };
  const what = [h.beds !== null && `${h.beds} bed`, "rental"].filter(Boolean).join(" ");
  const where = h.hood.startsWith("near ") ? h.hood : `in ${h.hood}`;
  return { called: `the ${what} ${where}`, subject: `${what[0].toUpperCase()}${what.slice(1)} ${where}` };
}

// Ways to reach whoever's renting it out. Nothing is sent from here: each one
// opens with the message written, to check over first.
function Ways({ home: h, moveIn, today }: Props) {
  const { contact, phone, email } = h.sheet ?? {};
  const link = h.links[0];
  const message = firstMessage({ ...askingAbout(h), sheet: h.sheet, url: link?.url ?? null, asks: h.asks }, moveIn, today);
  const copy = async (then: string) => flash((await copyText(message.body)) ? `message copied${then}` : "couldn't copy the message");
  const own = { phones: phonesIn(phone), emails: emailsIn(email) };
  const phones = once([...own.phones, ...h.reach.phones]);
  const emails = [...new Set([...own.emails, ...h.reach.emails])];
  // a cell with no number or address in it still says something
  const said = [contact, !own.phones.length && phone, !own.emails.length && email].filter(Boolean);
  return (
    <>
      {said.map(s => (
        <p key={String(s)} className="hm-asker">{s}</p>
      ))}
      <ul className="hm-ways">
        {phones.flatMap(p => [
          p.call && <Way key={`call ${p.shown}`} how="call" to={p.shown} href={p.call} />,
          p.text && <Way key={`text ${p.shown}`} how="text" to={p.shown} href={smsTo(p.text, message)} />,
        ])}
        {emails.flatMap(to => [
          <Way key={to} how="email" to={to} href={mailTo(to, message)} />,
          <Way key={`gmail ${to}`} how="gmail" to={to} href={gmailTo(to, message)} out />,
        ])}
        {link ? (
          <Way how="copy" to={`a message, and open ${link.name}`} href={link.url} out onClick={() => void copy(`, paste it on ${link.name}`)} />
        ) : (
          <li>
            <button type="button" onClick={() => void copy("")}>
              <b>copy</b> <span>a message</span>
            </button>
          </li>
        )}
      </ul>
    </>
  );
}

function Way({ how, to, out, ...props }: { how: string; to: string; out?: boolean } & ComponentProps<"a">) {
  const Link = out ? Out : "a";
  return (
    <li>
      <Link {...props}>
        <b>{how}</b> <span>{to}</span>
      </Link>
    </li>
  );
}

// On a card: its status, which is also what you press to get in touch.
export function Stage(props: Props) {
  const h = props.home;
  const pop = usePopover();
  const called = h.called ?? h.address ?? h.title;
  const rest = about(h);
  if (h.sheet && h.passed) return <p className="hm-stage">{[stageOf(h), rest].filter(Boolean).join(" · ")}</p>;
  if (!canReach(h)) return null;
  return (
    <div className="hm-stage">
      <button type="button" className="hm-reach" aria-haspopup="dialog" {...pop.button}>
        <Bottle />
        <span>{stageOf(h)}</span>
      </button>
      {rest && <span>{rest}</span>}
      <div {...pop.panel} className="pop hm-pop" role="dialog" aria-label={`contact about ${called}`}>
        <div className="hm-sheet-top">
          <h2 className="shead">{called}</h2>
          <button type="button" className="chip" onClick={pop.close}>
            close
          </button>
        </div>
        <div className="hm-pop-in">
          <Ways {...props} />
          {h.sheet?.notes && <p className="hint">{h.sheet.notes}</p>}
        </div>
      </div>
    </div>
  );
}

// The same with the home open, where there's room for it all.
export function GetInTouch(props: Props) {
  const h = props.home;
  return (
    <section>
      <h2 className="shead">{stageOf(h)}</h2>
      {about(h) && <p className="hint">{about(h)}</p>}
      <Ways {...props} />
    </section>
  );
}

const Bottle = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9.5 3h5M10 3v4.5C7.5 8.7 7 10.3 7 12v7a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-7c0-1.7-.5-3.3-3-4.5V3M10 12.5h4M10 15.5h4" />
  </svg>
);
