import Link from "next/link";
import type { NewsSummary } from "@/lib/news/listing";
import { getNewsSource } from "@/lib/news/source";
export function NewsSource({ article }: { article: NewsSummary }) {
  const source = getNewsSource(article);
  return (
    <span className="news-source">
      {source.slug ? (
        <Link href={`/departments/${source.slug}`}>{source.name}</Link>
      ) : (
        source.name
      )}
    </span>
  );
}
