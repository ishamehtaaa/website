import { Shore } from "@/components/Shore";
import { TopBar } from "@/components/TopBar";
import { isOwner } from "@/server/auth";
import { listGuestbook, visitCount } from "@/server/home";
import { Guestbook } from "./Guestbook";
import { VisitCount } from "./VisitCount";
import "./home.css";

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
