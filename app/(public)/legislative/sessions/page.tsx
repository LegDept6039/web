import { publicTerm } from "@/lib/legislative/terms-server";
import { inTerm, philippineDate } from "@/lib/legislative/terms";
import { TermSelector } from "@/components/legislative/TermSelector";
import {
  TermNavigation,
  TermResults,
} from "@/components/legislative/TermNavigation";
import type { Metadata } from "next";
import { getSessions } from "@/lib/api";
import { PageHero } from "@/components/shared/ui";
import { SessionCard } from "@/components/legislative/SessionCard";
import Link from "next/link";
import { pageDetails, paginationHref } from "@/lib/admin/pagination";
import styles from "@/components/legislative/ResolutionArchive.module.css";
export const metadata: Metadata = {
  title: "Council sessions",
  description:
    "Regular sessions, special sessions, and caucus meetings of the Sangguniang Bayan.",
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ term?: string; page?: string | string[] }>;
}) {
  const params = await searchParams;
  const { terms, selected } = await publicTerm(params.term);
  const sessions = (await getSessions()).filter((session) =>
    inTerm(session, selected),
  );
  const pagination = pageDetails(sessions.length, params.page, 12);
  const { page, pageCount, start, end, total, from, to } = pagination;
  const pages = [...new Set([1, page - 1, page, page + 1, pageCount])]
    .filter((value) => value >= 1 && value <= pageCount)
    .sort((a, b) => a - b);
  const href = (value: number) => paginationHref({ term: selected }, value);
  return (
    <>
      <PageHero
        title="Council sessions"
        eyebrow="SANGGUNIANG BAYAN"
        description="Follow the proceedings, discussions, and work of your municipal council."
      />
      <section className="container section">
        <TermNavigation>
          <TermSelector
            terms={terms}
            selected={selected}
            today={philippineDate()}
          />
          <TermResults variant="cards">
            {total ? (
              <div className="session-grid">
                {sessions.slice(from, to + 1).map((s) => (
                  <SessionCard key={s.id} session={s} />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <h2>No sessions found</h2>
                <p>There are no published sessions in the selected term.</p>
              </div>
            )}
            <nav className={styles.pagination} aria-label="Sessions pagination">
              <p>
                Showing {start}–{end} of {total} sessions{" · "}Page {page} of{" "}
                {pageCount}
              </p>
              {pageCount > 1 && (
                <div className={styles.links}>
                  {page > 1 && (
                    <Link href={href(page - 1)} rel="prev">
                      Previous page
                    </Link>
                  )}
                  {pages.map((value, index) => (
                    <span key={value} className={styles.pageItem}>
                      {index > 0 && value - pages[index - 1] > 1 && (
                        <span aria-hidden="true">…</span>
                      )}
                      {value === page ? (
                        <span aria-current="page" className={styles.current}>
                          <span className="sr-only">Page </span>
                          {value}
                        </span>
                      ) : (
                        <Link href={href(value)} aria-label={`Page ${value}`}>
                          {value}
                        </Link>
                      )}
                    </span>
                  ))}
                  {page < pageCount && (
                    <Link href={href(page + 1)} rel="next">
                      Next page
                    </Link>
                  )}
                </div>
              )}
            </nav>
          </TermResults>
        </TermNavigation>
      </section>
    </>
  );
}
