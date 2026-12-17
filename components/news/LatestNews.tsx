import Link from "next/link";
import { isEditorialReview, newsDate, visibleNews } from "@/data/news";
import { NewsSpotlight, type NewsPreview } from "./NewsSpotlight";

export function LatestNews() {
  const stories: NewsPreview[] = visibleNews().slice(0, 5).map(({ slug, title, summary, category, date, status, image, artworkAccent }) => ({
    slug, title, summary, category, date, status, image, artworkAccent, displayDate: newsDate(date),
  }));
  if (!stories.length) return null;

  return (
    <section className="px-5 py-14 sm:px-8 sm:py-16" aria-labelledby="latest-news">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <h2 id="latest-news" className="scroll-mt-24 font-display text-4xl font-black leading-none text-white sm:text-5xl">Latest Xenon news</h2>
          <Link href="/updates" className="news-story-link">View all news <span aria-hidden="true">→</span></Link>
        </div>
        {isEditorialReview() ? <p className="mt-3 text-sm font-bold text-volt">Local editorial review · Includes drafts</p> : null}
        <NewsSpotlight stories={stories} />
      </div>
    </section>
  );
}
