import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import Link from "next/link";
import type { Metadata } from "next";
import { NewsArtwork } from "@/components/news/NewsArtwork";
import { visibleNews, isEditorialReview, newsDate, type NewsArticle } from "@/data/news";

export const dynamic = "force-dynamic";
export function generateMetadata(): Metadata {
  const title = "News & Updates | Xenon Esports";
  const description = "Follow Xenon’s recruiting, Rocket League and Valorant programmes, content work and community events.";
  const images = ["/branding/socials-banner.webp"];
  return { title, description, alternates: { canonical: "/updates" },
    robots: isEditorialReview() ? { index: false, follow: false } : undefined,
    openGraph: { title, description, url: "/updates", images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

function NewsCard({ article, featured = false }: { article: NewsArticle; featured?: boolean }) {
  const titleId = `archive-${article.slug}`;
  return (
    <article className={featured ? "news-archive-card news-archive-feature" : "news-archive-card"}>
      <Link href={`/updates/${article.slug}`} aria-labelledby={titleId}>
        <NewsArtwork article={article} sizes={featured
          ? "(min-width: 1280px) 650px, (min-width: 768px) 52vw, calc(100vw - 40px)"
          : "(min-width: 1280px) 410px, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, calc(100vw - 40px)"} />
        <div className="news-archive-copy">
          <p className="news-story-meta">
            {article.category}<span aria-hidden="true">·</span><time dateTime={article.date}>{newsDate(article.date)}</time>
            {article.status === "draft" ? <span className="text-volt">Draft</span> : null}
          </p>
          <h2 id={titleId}>{article.title}</h2>
          <p className="news-story-summary">{article.summary}</p>
          <span className="news-story-link" aria-hidden="true">Read story <span>→</span></span>
        </div>
      </Link>
    </article>
  );
}

export default async function UpdatesPage({ searchParams }: { searchParams: Promise<{ category?: string | string[] }> }) {
  const stories = visibleNews();
  const categories = Array.from(new Set(stories.map(({ category }) => category))).sort((a, b) => a.localeCompare(b));
  const requestedCategory = (await searchParams).category;
  const category = typeof requestedCategory === "string" && categories.includes(requestedCategory) ? requestedCategory : null;
  const featured = category ? null : stories[0];
  const cards = category ? stories.filter((article) => article.category === category) : stories.slice(1);

  return (
    <main className="xenon-shell min-h-screen">
      <Navbar />
      <section className="px-5 py-14 sm:px-8 sm:py-20" aria-labelledby="news-archive-title">
        <div className="mx-auto max-w-7xl">
          <h1 id="news-archive-title" className="max-w-4xl font-display text-5xl font-black leading-none text-white sm:text-7xl">Xenon news.</h1>
          <p className="mt-4 max-w-2xl text-lg leading-8 text-steel">Team announcements, community events, and updates from across Xenon.</p>
          {isEditorialReview() ? <p className="mt-6 text-sm font-bold text-volt">Local editorial review · Drafts and proposed release dates</p> : null}
          {categories.length > 1 ? (
            <nav className="news-archive-filters" aria-label="Filter news by category">
              <Link href="/updates" scroll={false} aria-current={!category ? "page" : undefined}>All stories</Link>
              {categories.map((name) => (
                <Link key={name} href={{ pathname: "/updates", query: { category: name } }} scroll={false}
                  aria-current={category === name ? "page" : undefined}>{name}</Link>
              ))}
            </nav>
          ) : null}
          {featured ? <NewsCard article={featured} featured /> : null}
          {cards.length ? (
            <div className="news-archive-grid">
              {cards.map((article) => <NewsCard key={article.slug} article={article} />)}
            </div>
          ) : null}
          {!stories.length ? <p className="mt-8 text-steel">No stories published yet.</p> : null}
        </div>
      </section>
      <Footer />
    </main>
  );
}
