import type { Metadata } from "next";
import { TopBar } from "@/components/top-bar";
import { isOwner, loginEnabled } from "@/server/auth";
import { sitePath } from "@/server/http";
import { LoginForm, LogoutButton } from "@/features/login/components/login-form";
import "@/features/login/login.css";

export const metadata: Metadata = { title: "log in", robots: { index: false } };

// Where to go afterwards: ?next=/bookshelf (paths on this site only).
export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const next = sitePath((await searchParams).next);
  const owner = await isOwner();
  return (
    <div className="login-page shell">
      <TopBar friends={false} title={owner ? "you're logged in" : "log in"} />
      <main>
        {owner ? (
          <div className="form-actions">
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
