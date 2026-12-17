"use client";

import Link from "next/link";
import { useId, useState } from "react";
import type { NewsArticle } from "@/data/news";
import { NewsArtwork } from "./NewsArtwork";

export type NewsPreview = Pick<NewsArticle, "slug" | "title" | "summary" | "category" | "date" | "status" | "image" | "artworkAccent"> & { displayDate: string };

export function NewsSpotlight({ stories }: { stories: NewsPreview[] }) {
  const [selectedSlug, setSelectedSlug] = useState(stories[0]?.slug);
  const panelId = useId();
  const titleId = `${panelId}-title`;
  const selected = stories.find(({ slug }) => slug === selectedSlug) ?? stories[0];
  if (!selected) return null;

  return (
    <div className="news-spotlight">
      {stories.length > 1 ? (
        <div className="news-story-rail" role="group" aria-label="Choose a story to preview">
          {stories.map((story) => (
            <button key={story.slug} type="button" className="news-story-choice" aria-pressed={story.slug === selected.slug}
              aria-controls={panelId} onClick={() => setSelectedSlug(story.slug)}>
              <span className="news-story-meta">
                {story.category}<span aria-hidden="true">·</span><time dateTime={story.date}>{story.displayDate}</time>
                {story.status === "draft" ? <span className="text-volt">Draft</span> : null}
              </span>
              <span className="news-story-title">{story.title}</span>
            </button>
          ))}
        </div>
      ) : null}

      <article id={panelId} aria-labelledby={titleId} className="news-spotlight-panel">
        <NewsArtwork article={selected} sizes="(min-width: 1280px) 770px, (min-width: 900px) 60vw, calc(100vw - 40px)" />
        <div className="news-spotlight-content">
          <p className="news-story-meta">
            {selected.category}<span aria-hidden="true">·</span><time dateTime={selected.date}>{selected.displayDate}</time>
            {selected.status === "draft" ? <span className="text-volt">Draft</span> : null}
          </p>
          <h3 id={titleId} aria-live="polite" className="news-spotlight-title">{selected.title}</h3>
          <p className="news-story-summary">{selected.summary}</p>
          <Link href={`/updates/${selected.slug}`} className="news-story-link">Read story <span aria-hidden="true">→</span></Link>
        </div>
      </article>
    </div>
  );
}
