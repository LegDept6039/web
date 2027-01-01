import { publicTerm } from "@/lib/legislative/terms-server";
import { philippineDate } from "@/lib/legislative/terms";
import { TermSelector } from "@/components/legislative/TermSelector";
import { TermNavigation } from "@/components/legislative/TermNavigation";
import type { Metadata } from "next";
import { getResolutionArchive } from "@/lib/legislative/resolution-archive-server";
import { PageHero } from "@/components/shared/ui";
import { DocumentDirectory } from "@/components/legislative/DocumentDirectory";
export const metadata: Metadata = {
  title: "Ordinances",
  description:
    "Search municipal ordinances by title, number, author, and year.",
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const value = (key: string) =>
    typeof params[key] === "string" ? params[key] : undefined;
  const requestedTerm = value("term");
  const archiveInput = {
    year: value("year"),
    q: value("q"),
    page: value("page"),
  };
  // All terms is known without a term lookup. Start independent public reads
  // together; explicit term IDs still wait for the existing validation.
  const [{ terms, selected }, initial] = await Promise.all([
    publicTerm(requestedTerm, { allowAll: true }),
    !requestedTerm || requestedTerm === "all"
      ? getResolutionArchive({ ...archiveInput, term: "all" }, "ordinances")
      : undefined,
  ]);
  const result =
    initial ??
    (await getResolutionArchive(
      { ...archiveInput, term: selected },
      "ordinances",
    ));
  return (
    <>
      <PageHero
        title="Ordinances"
        eyebrow="SANGGUNIANG BAYAN • LEGISLATIVE RECORDS"
        description="Explore local measures and the decisions that shape our municipality."
      />
      <section className="container section">
        <TermNavigation>
          <TermSelector
            allowAll
            terms={terms}
            selected={selected}
            today={philippineDate()}
          />
          <DocumentDirectory
            kind="ordinances"
            term={selected}
            result={result}
          />
        </TermNavigation>
      </section>
    </>
  );
}
