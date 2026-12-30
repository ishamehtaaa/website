import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { dayText } from "@/lib/dates";
import { amountText, formatMoney } from "@/lib/statements";
import { plural } from "@/lib/text";
import type { PaidBack, ReportLine } from "@/lib/types";
import { friendReport } from "@/server/money";
import { StatementRecord } from "../../money/StatementRecord";
import "./owed.css";

// A friend's report, from the link I send them (made on /money): what they
// owe me and for what, and what they've paid back. Read-only, no log-in; the
// link is the key, and a new link or "stop sharing" turns it off.
export const metadata: Metadata = {
  title: { absolute: "what you owe isha" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const sum = (lines: ReportLine[]) => lines.reduce((n, l) => n + l.share, 0);

// each thing: when, what and its total, their share on the right, and the
// statement's own line for it underneath (folded)
function Lines({ lines, legend = true }: { lines: ReportLine[]; legend?: boolean }) {
  return (
    <>
      {legend && (
        <p className="hint ow-legend" aria-hidden>
          your share
        </p>
      )}
      <ul className="ow-lines lines">
        {lines.map((l, i) => (
          <li key={i}>
            <div className="ow-line">
              <span className="ow-date">{dayText(l.date)}</span>
              <span className="ow-what">
                {l.description}
                <span className="ow-of">{l.theyPaid ? "you paid · isha's share" : `of ${amountText(l.total)}`}</span>
              </span>
              <span className="amount">{formatMoney(l.share)}</span>
            </div>
            <StatementRecord fields={l.record} />
          </li>
        ))}
      </ul>
    </>
  );
}

// what they paid back, under the transfer that paid it (when I linked one)
function PaidBackList({ groups }: { groups: PaidBack[] }) {
  return groups.map(({ transfer, lines }, i) => (
    <div key={i} className="ow-paid">
      {transfer ? (
        <p className="ow-paid-head">
          {dayText(transfer.date)} · {transfer.fromThem ? "you sent" : "isha sent you"} <b>{formatMoney(transfer.amount)}</b>
        </p>
      ) : (
        groups.length > 1 && <p className="ow-paid-head">also paid back</p>
      )}
      <Lines lines={lines} legend={i === 0} />
    </div>
  ));
}

export default async function OwedPage({ params }: { params: Promise<{ token: string }> }) {
  const report = friendReport((await params).token);
  if (!report) notFound();
  const owes = sum(report.open);
  const settled = report.paidBack.flatMap(p => p.lines);
  const paid = sum(settled);

  return (
    <div className="owed-page shell">
      <TopBar title={`hi ${report.name}`} friends={false} />
      <p className="ow-head">
        {owes > 0 ? (
          <>
            you owe isha <b>{formatMoney(owes)}</b>
          </>
        ) : owes < 0 ? (
          <>
            isha owes you <b>{formatMoney(-owes)}</b>
          </>
        ) : (
          "you're all square with isha"
        )}
      </p>
      {report.open.length > 0 && (
        <p className="note">
          for {plural(report.open.length, "thing")} you split
        </p>
      )}

      {report.open.length > 0 && (
        <section className="ow-section">
          <Lines lines={report.open} />
        </section>
      )}

      {settled.length > 0 && (
        <details className="fold ow-section">
          <summary className="shead">
            paid back <span>{formatMoney(paid)} · {settled.length}</span>
          </summary>
          <PaidBackList groups={report.paidBack} />
        </details>
      )}

      {!report.open.length && !settled.length && <p className="note">nothing split yet.</p>}
    </div>
  );
}
