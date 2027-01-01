import type { NewsArticle } from "@/types";
import type { SupabaseConfig } from "@/lib/content/config";
import type { ContentFetch } from "@/lib/content/supabase";
import { decodeRecord } from "@/lib/content/schema";

export type NewsSummary = Omit<
  NewsArticle,
  "content" | "richBody" | "galleryImages"
>;

export function newsSummary(article: NewsArticle): NewsSummary {
  return {
    id: article.id,
    slug: article.slug,
    title: article.title,
    category: article.category,
    date: article.date,
    excerpt: article.excerpt,
    image: article.image,
    source: article.source,
    officeId: article.officeId,
    barangayId: article.barangayId,
    contentScope: article.contentScope,
    isSample: article.isSample,
  };
}

/** Cards/search filters never need the story body or its gallery. */
export async function readNewsSummaries(
  config: SupabaseConfig,
  request: ContentFetch = fetch,
  limit?: number,
  officeId?: string,
) {
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw new Error("Invalid news limit.");
  const articles: NewsSummary[] = [];
  let total: number | undefined;
  for (let page = 0; page < 200; page++) {
    const params = new URLSearchParams({
      select:
        "id,slug,title,category,date,excerpt,image,source,office_id,barangay_id,content_scope,is_sample",
      published: "eq.true",
      order: "sort_order.asc,id.asc",
      limit: String(
        Math.min(500, limit === undefined ? 500 : limit - articles.length),
      ),
      offset: String(articles.length),
    });
    if (officeId !== undefined) params.set("office_id", `eq.${officeId}`);
    const response = await request(
      `${config.url}/rest/v1/published_news?${params}`,
      {
        headers: {
          apikey: config.key,
          Accept: "application/json",
          ...(total === undefined && limit === undefined
            ? { Prefer: "count=exact" }
            : {}),
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!response.ok)
      throw new Error(`Could not load news (HTTP ${response.status}).`);
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) throw new Error("Invalid news response.");
    const count = response.headers.get("content-range")?.split("/")[1];
    if (count && /^\d+$/.test(count)) total = Number(count);
    articles.push(
      ...rows.map((row) =>
        newsSummary(
          decodeRecord("news", {
            content: [],
            ...(row as Record<string, unknown>),
          }),
        ),
      ),
    );
    if (limit !== undefined && articles.length >= limit)
      return articles.slice(0, limit);
    if (total !== undefined && articles.length >= total) return articles;
    if (!rows.length) {
      if (total !== undefined && articles.length < total)
        throw new Error("Incomplete news response.");
      return articles;
    }
  }
  throw new Error("Too many news records to load.");
}
