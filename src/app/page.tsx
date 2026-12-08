import { AuthControl } from "@/components/AuthControl";
import { SiteNav } from "@/components/SiteNav";
import { isOwner } from "@/server/auth";
import { listGuestbook, visitCount } from "@/server/home";
import { Guestbook } from "./Guestbook";
import { VisitCount } from "./VisitCount";
import "./home.css";

export const dynamic = "force-dynamic";

export default async function Home() {
  const owner = await isOwner();
  return (
    <div className="home-page">
      <header className="home-nav">
        <SiteNav current="home" />
        <AuthControl owner={owner} here="/" />
      </header>

      <main>
        <h1>welcome to isha&apos;s house</h1>
        <p>currently under construction...see you soon</p>
        <VisitCount initial={visitCount()} />
      </main>

      <Guestbook initial={listGuestbook()} owner={owner} />
    </div>
  );
}
