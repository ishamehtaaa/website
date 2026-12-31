import type { Metadata } from "next";
import { requireApp } from "@/server/auth";
import { moneyState } from "@/server/money";
import { Money } from "./Money";
import "./money.css";

// Just me: my statements, what I spent, and which charges friends owe me for.
export const metadata: Metadata = { title: { absolute: "money" }, robots: { index: false, follow: false } };

export default async function MoneyPage() {
  await requireApp("money");
  return (
    <div className="money-page shell">
      <Money initial={moneyState()} />
    </div>
  );
}
