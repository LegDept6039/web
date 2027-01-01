import type { Metadata } from "next";
import { PageHero } from "@/components/shared/ui";
import { SiteSearch } from "@/components/shared/SiteSearch";
import { getSiteSearch } from "@/lib/search/server";
export const metadata: Metadata = { title: "Search the municipal portal" };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const result = await getSiteSearch(await searchParams);
  return (
    <>
      <PageHero
        title="What can we help you find?"
        eyebrow="SEARCH THE MUNICIPAL PORTAL"
        description="Find service information, legislative records, and municipal updates."
      />
      <section className="container section">
        <SiteSearch result={result} />
      </section>
    </>
  );
}
