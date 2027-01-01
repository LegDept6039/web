import { SectionHeader } from "@/components/shared/ui";
import { NewsGrid } from "@/components/news/NewsCard";
import type { NewsSummary } from "@/lib/news/listing";
export function LatestNews({ news }: { news: NewsSummary[] }) {
  return (
    <>
      <section className="light-section section home-news">
        <div className="container">
          <SectionHeader
            eyebrow="AROUND THE MUNICIPALITY"
            title="News & community updates"
            href="/news"
            linkText="All news & updates"
          />
          <NewsGrid articles={news.slice(0, 3)} uniform />
        </div>
      </section>
    </>
  );
}
