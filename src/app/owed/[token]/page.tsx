import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/TopBar";
import { amountText, formatMoney } from "@/lib/statements";
import type { ReportLine } from "@/lib/types";
import { friendReport } from "@/server/money";
import "./owed.css";

// A friend's report, from the link I send them (made on /money): what they
// owe me and for what, and what they've paid back. Read-only, no log-in; the
// link is the key, and a new link or "stop sharing" turns it off.
export const metadata: Metadata = {
  title: { absolute: "what you owe isha" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (d: string) => `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}`;
const sum = (lines: ReportLine[]) => lines.reduce((n, l) => n + l.share, 0);

function Lines({ lines }: { lines: ReportLine[] }) {
  return (
    <table className="ow-lines">
      <thead>
        <tr>
          <th>date</th>
          <th>what</th>
          <th className="num">total</th>
          <th className="num">your share</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={i}>
            <td className="ow-date">{day(l.date)}</td>
            <td>{l.description}</td>
            <td className="num ow-total">{amountText(l.total)}</td>
            <td className="num">{formatMoney(l.share)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function OwedPage({ params }: { params: Promise<{ token: string }> }) {
  const report = friendReport((await params).token);
  if (!report) notFound();
  const owes = sum(report.open);
  const paid = sum(report.settled);

  return (
    <div className="owed-page shell">
      <TopBar title={`hi ${report.name}`} />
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
          for {report.open.length} thing{report.open.length === 1 ? "" : "s"} you split. This page keeps itself up to date.
        </p>
      )}

      {report.open.length > 0 && (
        <section className="ow-section">
          <Lines lines={report.open} />
        </section>
      )}

      {report.settled.length > 0 && (
        <details className="ow-section ow-settled">
          <summary className="shead">
            paid back <span>{formatMoney(paid)} · {report.settled.length}</span>
          </summary>
          <Lines lines={report.settled} />
        </details>
      )}

      {!report.open.length && !report.settled.length && <p className="note">Nothing split yet.</p>}
    </div>
  );
}
