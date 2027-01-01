import { publicTerm } from "@/lib/legislative/terms-server";
import { inTerm, philippineDate } from "@/lib/legislative/terms";
import { TermSelector } from "@/components/legislative/TermSelector";
import { TermNavigation } from "@/components/legislative/TermNavigation";
import type { Metadata } from "next";
import { getCommittees, getOfficials } from "@/lib/api";
import { CommitteeDirectory } from "@/components/officials/CommitteeDirectory";
import { PageHero } from "@/components/shared/ui";
export const metadata: Metadata = { title: "Standing committees" };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ term?: string }>;
}) {
  const { terms, selected } = await publicTerm((await searchParams).term);
  const filters = { term_id: selected === "unassigned" ? null : selected };
  const [committees, officials] =
    selected === "none"
      ? [[], []]
      : await Promise.all([getCommittees(filters), getOfficials(filters)]);
  const names = new Map(
    officials.map((official) => [official.id, official.name]),
  );
  const directory = committees
    .filter((c) => inTerm(c, selected))
    .map((committee) => ({
      id: committee.id,
      name: committee.name,
      responsibility: committee.responsibility,
      chair: committee.chairId
        ? names.get(committee.chairId) || ""
        : committee.chair,
      viceChair: names.get(committee.viceChairId || "") || "",
      members: [
        committee.member1Id,
        committee.member2Id,
        committee.member3Id,
        committee.member4Id,
      ]
        .map((id) => names.get(id || ""))
        .filter((name): name is string => Boolean(name)),
    }));
  return (
    <>
      <PageHero
        title="Standing committees"
        eyebrow="SANGGUNIANG BAYAN"
        description="Focused review, informed discussion, and community consultation."
      />
      <section className="container section">
        <TermNavigation>
          <TermSelector
            terms={terms}
            selected={selected}
            today={philippineDate()}
          />
          <CommitteeDirectory committees={directory} />
        </TermNavigation>
      </section>
    </>
  );
}
