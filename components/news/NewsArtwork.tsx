import Image from "next/image";
import type { NewsArticle } from "@/data/news";

export function NewsArtwork({ article, sizes }: {
  article: Pick<NewsArticle, "image" | "category" | "artworkAccent">;
  sizes: string;
}) {
  const { image, category, artworkAccent } = article;
  if (image) return (
    <div className="news-artwork">
      <Image src={image.src} alt={image.alt} fill sizes={sizes} className={image.width / image.height > 3.5 ? "news-artwork-panoramic" : undefined} />
    </div>
  );

  return (
    <div className="news-artwork news-artwork-brand" data-category={category} data-accent={artworkAccent} aria-hidden="true">
      <Image src="/branding/logoXE.webp" alt="" fill sizes="(min-width: 768px) 180px, 120px" className="news-artwork-mark" />
    </div>
  );
}
