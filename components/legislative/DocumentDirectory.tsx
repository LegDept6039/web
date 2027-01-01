"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Search, ArrowUpRight, X } from "lucide-react";
import type { ResolutionArchiveResult } from "@/lib/legislative/resolution-archive";
import { formatDate } from "@/lib/utils";
import { EmptyState } from "@/components/shared/ui";
import { TermResults } from "./TermNavigation";
import { documentNumberForDisplay } from "@/lib/legislative/document-number";
import { documentAuthorshipSummary } from "@/lib/legislative/document-authorship";
import styles from "./ResolutionArchive.module.css";
export function DocumentDirectory({
  result,
  term,
  kind,
}: {
  result: ResolutionArchiveResult;
  term: string;
  kind: "ordinances" | "resolutions";
}) {
  const router = useRouter();
  const [query, setQuery] = useState(result.query);
  const [year, setYear] = useState(result.year);
  const draft = useRef({ query: result.query, year: result.year });
  const committed = useRef({ query: result.query, year: result.year });
  const { documents: filtered, total, years, page, pageSize } = result;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const href = (value: number, q = result.query, y = result.year) => {
    const params = new URLSearchParams({ term });
    if (q.trim()) params.set("q", q.trim());
    if (y !== "all") params.set("year", y);
    if (value > 1) params.set("page", String(value));
    return `/legislative/${kind}?${params}`;
  };
  // Debounce typing while retaining the existing live-search controls. The
  // complete dataset is searched in Postgres before returning a single page.
  useEffect(() => {
    const previous = committed.current;
    committed.current = { query: result.query, year: result.year };
    if (
      draft.current.query === previous.query &&
      draft.current.year === previous.year
    ) {
      draft.current = committed.current;
      setQuery(result.query);
      setYear(result.year);
    }
  }, [result.query, result.year]);
  useEffect(() => {
    if (query.trim() === result.query && year === result.year) return;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ term });
      if (query.trim()) params.set("q", query.trim());
      if (year !== "all") params.set("year", year);
      router.replace(`/legislative/${kind}?${params}`, { scroll: false });
    }, 300);
    return () => clearTimeout(timer);
  }, [query, year, result.query, result.year, term, kind, router]);
  const pages = [...new Set([1, page - 1, page, page + 1, pageCount])]
    .filter((value) => value >= 1 && value <= pageCount)
    .sort((a, b) => a - b);
  return (
    <>
      <div className="filter-bar">
        <label className="search-field">
          <Search size={19} />
          <span className="sr-only">Search {kind}</span>
          <input
            placeholder={`Search ${kind} by title, number, or author…`}
            value={query}
            maxLength={200}
            onChange={(e) => {
              draft.current.query = e.target.value;
              setQuery(e.target.value);
            }}
          />
        </label>
        <label className="select-field">
          <span className="sr-only">Filter by year</span>
          <select
            value={year}
            onChange={(e) => {
              draft.current.year = e.target.value;
              setYear(e.target.value);
            }}
          >
            <option value="all">All years</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <button
          className="reset-button"
          onClick={() => {
            setYear("all");
            setQuery("");
            draft.current = { query: "", year: "all" };
          }}
        >
          <X size={15} />
          Reset
        </button>
      </div>
      <TermResults>
        <div className="results-count" aria-live="polite">
          {total} {kind} found <span>Published legislative records</span>
        </div>
        {filtered.length > 0 && (
          <table className="legislative-table">
            <caption className="sr-only">Published {kind}</caption>
            <colgroup>
              <col className="record-number" />
              <col />
              <col className="record-date" />
              <col className="record-actions" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">No.</th>
                <th scope="col">
                  {kind === "ordinances" ? "Ordinance" : "Resolution"} title
                </th>
                <th scope="col">Approved</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => (
                <tr key={d.id}>
                  <td data-label="No.">
                    {documentNumberForDisplay(d.number, d.year)}
                  </td>
                  <td className="record-title">
                    <h2>{d.title}</h2>
                    <p>{documentAuthorshipSummary(d)}</p>
                    <span className="status">{d.status}</span>
                  </td>
                  <td data-label="Approved">{formatDate(d.dateApproved)}</td>
                  <td>
                    <Link
                      href={`/legislative/${kind}/${d.id}`}
                      prefetch={false}
                      className="text-link"
                    >
                      View record
                      <ArrowUpRight size={14} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!filtered.length && <EmptyState />}
        {total > 0 && (
          <nav
            className={styles.pagination}
            aria-label={`${kind === "ordinances" ? "Ordinances" : "Resolutions"} pagination`}
          >
            <p>
              Showing {(page - 1) * pageSize + 1}–
              {Math.min(page * pageSize, total)} of {total}
              {" · "}Page {page} of {pageCount}
            </p>
            {pageCount > 1 && (
              <div className={styles.links}>
                {page > 1 && (
                  <Link href={href(page - 1)} rel="prev">
                    Previous page
                  </Link>
                )}
                {pages.map((value) =>
                  value === page ? (
                    <span
                      key={value}
                      aria-current="page"
                      className={styles.current}
                    >
                      {value}
                    </span>
                  ) : (
                    <Link
                      key={value}
                      href={href(value)}
                      aria-label={`Page ${value}`}
                    >
                      {value}
                    </Link>
                  ),
                )}
                {page < pageCount && (
                  <Link href={href(page + 1)} rel="next">
                    Next page
                  </Link>
                )}
              </div>
            )}
          </nav>
        )}
      </TermResults>
    </>
  );
}
