import type { MoneyState } from "@/lib/types";

// Everything the page looks up, worked out once per change to the state.
export type Books = ReturnType<typeof booksOf>;

export function booksOf({ transactions, splits, friends }: MoneyState) {
  // what each friend still owes, and for how many things
  const owed = new Map<number, { cents: number; count: number }>();
  for (const s of splits) {
    if (s.settledAt) continue;
    const o = owed.get(s.friendId) ?? { cents: 0, count: 0 };
    owed.set(s.friendId, { cents: o.cents + s.amount, count: o.count + 1 });
  }
  return {
    transactions,
    owed,
    sharesOf: Map.groupBy(splits, s => s.transactionId),
    inDocument: Map.groupBy(transactions, tx => tx.documentId),
    // transfer -> the friend it settled up with (theirs to me, or mine to them)
    settledBy: new Map(splits.flatMap(s => (s.paidWith ? [[s.paidWith, s.friendId] as const] : []))),
    nameOf: new Map(friends.map(f => [f.id, f.name])),
  };
}
