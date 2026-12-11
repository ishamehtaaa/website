import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { isOwner, loginEnabled } from "@/server/auth";
import { sitePath } from "@/server/http";
import { LoginForm, LogoutButton } from "./LoginForm";
import "./login.css";

export const metadata: Metadata = { title: "log in", robots: { index: false } };
export const dynamic = "force-dynamic";

// Where to go afterwards: ?next=/bookshelf (paths on this site only).
export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const next = sitePath((await searchParams).next);
  return (
    <div className="login-page shell">
      <TopBar />
      <main>
        {(await isOwner()) ? (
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
