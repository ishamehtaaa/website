"use client";
import { flash } from "@/components/flash";
import { Out } from "@/components/out";
import { copyText } from "@/components/share-link";
import { emailsIn, firstMessage, firstName, gmailTo, mailTo, phonesIn, smsTo } from "@/features/homes/lib/contact";
import type { HomeView } from "@/features/homes/server/homes";

type Props = { home: HomeView; moveIn: string | null; today: string };

// Ways to reach whoever's renting it out. Nothing is sent from here: each one
// opens with the message written, to check over first.
export function ContactWays({ home: h, moveIn, today }: Props) {
  if (!h.sheet) return null;
  const link = h.links[0];
  const message = firstMessage({ called: h.called ?? h.title, sheet: h.sheet, url: link?.url ?? null }, moveIn, today);
  const copy = async (then: string) => flash((await copyText(message.body)) ? `message copied${then}` : "couldn't copy the message");
  return (
    <div className="hm-ways">
      {h.sheet.contact && <p>{h.sheet.contact}</p>}
      {emailsIn(h.sheet.email).map(to => (
        <p key={to}>
          <span>{to}</span>
          <a className="textlink" href={mailTo(to, message)}>
            draft an email
          </a>
          <Out className="textlink" href={gmailTo(to, message)}>
            in gmail
          </Out>
        </p>
      ))}
      {phonesIn(h.sheet.phone).map(p => (
        <p key={p.shown}>
          <span>{p.shown}</span>
          {p.call && (
            <a className="textlink" href={p.call} aria-label={`call ${p.shown}`}>
              call
            </a>
          )}
          {p.text && (
            <a className="textlink" href={smsTo(p.text, message)} aria-label={`text ${p.shown}`}>
              text
            </a>
          )}
        </p>
      ))}
      <p>
        {link && (
          <Out className="textlink" href={link.url} onClick={() => void copy(`, paste it on ${link.name}`)}>
            copy a message and open {link.name}
          </Out>
        )}
        {!link && (
          <button type="button" className="textlink" onClick={() => void copy("")}>
            copy a message
          </button>
        )}
      </p>
    </div>
  );
}

// The same, tucked under a card that's still to contact.
export function ContactDrop(props: Props) {
  const { sheet } = props.home;
  const name = firstName(sheet?.contact);
  return (
    <details className="hm-contact">
      <summary>contact{name && ` ${name}`}</summary>
      <ContactWays {...props} />
      {sheet?.notes && <p className="hint">{sheet.notes}</p>}
    </details>
  );
}
