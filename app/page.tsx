import { Suspense } from "react";
import { CommunityCTA } from "@/components/home/CommunityCTA";
import { FollowTheRebuild } from "@/components/home/FollowTheRebuild";
import { Hero } from "@/components/home/Hero";
import { Pillars } from "@/components/home/Pillars";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { CommunityProgress } from "@/components/home/CommunityProgress";
import { LatestNews } from "@/components/news/LatestNews";
import { WhatsOn } from "@/components/home/WhatsOn";
import { editorialValorantEvent } from "@/lib/editorial-events";

export const dynamic = "force-dynamic";

export default function Home() {
  const valorantEvent = editorialValorantEvent(false);
  return (
    <main className="xenon-shell min-h-screen">
      <Navbar />
      <Hero>
        <Suspense fallback={<p role="status" className="text-sm text-steel">Checking what&apos;s on…</p>}>
          <WhatsOn valorantEvent={valorantEvent} />
        </Suspense>
      </Hero>
      <LatestNews />
      <CommunityProgress valorantEvent={valorantEvent} />
      <Pillars />
      <FollowTheRebuild />
      <CommunityCTA />
      <Footer />
    </main>
  );
}
