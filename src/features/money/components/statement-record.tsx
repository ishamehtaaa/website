import "./statement-record.css";

// A transaction's line from the statement, field by field, as the bank wrote
// it: in my transaction dialog (all of it) and in a friend's report (minus
// anything private; see friendSafe). Folded until opened.
export function StatementRecord({ fields }: { fields: [string, string][] | null | undefined }) {
  if (!fields?.length) return null;
  return (
    <details className="fold stmt-record">
      <summary>statement record</summary>
      <dl>
        {fields.map(([k, v], i) => (
          <div key={i}>
            <dt>{k.replace(/_/g, " ")}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
