import type { Metadata } from "next";
import { SiteNav } from "@/components/SiteNav";
import { isOwner, loginEnabled } from "@/server/auth";
import { LoginForm, LogoutButton } from "./LoginForm";
import "./login.css";

export const metadata: Metadata = { title: "log in", robots: { index: false } };
export const dynamic = "force-dynamic";

// Where to go afterwards: ?next=/bookshelf. Same-site paths only, so this page
// can't be used to bounce someone to another site.
const safeNext = (raw: string | string[] | undefined) =>
  typeof raw === "string" && /^\/(?![/\\])/.test(raw) ? raw : "/";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const next = safeNext((await searchParams).next);
  const owner = await isOwner();

  return (
    <div className="login-page shell">
      <header className="topbar">
        <SiteNav current="login" />
      </header>
      <main>
        {owner ? (
          <div className="login-card">
            <h1 className="title">you&apos;re logged in</h1>
            <a className="btn primary" href={next}>
              continue →
            </a>
            <LogoutButton />
          </div>
        ) : (
          <LoginForm next={next} enabled={loginEnabled()} />
        )}
      </main>
    </div>
  );
}
