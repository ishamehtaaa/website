import { Shore } from "@/components/shore";
import { TopBar } from "@/components/top-bar";
import { isOwner } from "@/server/auth";
import { listGuestbook, visitCount } from "@/features/front-page/server/front-page";
import { Guestbook } from "@/features/front-page/components/guestbook";
import { VisitCount } from "@/features/front-page/components/visit-count";
import "@/features/front-page/front-page.css";

export default async function Home() {
  return (
    <div className="home-page shell">
      <TopBar />
      <main>
        <h1 className="title">welcome to isha&apos;s house</h1>
        <p className="sub">currently under construction… see you soon</p>
        <VisitCount initial={visitCount()} />
      </main>
      <Shore boats={["long", "medium", "short"]} />
      <Guestbook initial={listGuestbook()} owner={await isOwner()} />
    </div>
  );
}
