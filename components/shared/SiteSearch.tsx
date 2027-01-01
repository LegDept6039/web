"use client";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search, ArrowUpRight } from "lucide-react";
import { EmptyState } from "@/components/shared/ui";
import {
  normalizeSiteSearch,
  siteSearchHref,
  type SiteSearchResult,
} from "@/lib/search/site-search";
export function SiteSearch({ result }: { result: SiteSearchResult }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [input, setInput] = useState({
    value: result.query,
    committed: result.query,
  });
  // Back/forward navigation updates the input, while an in-flight older result
  // never erases text typed since that navigation began.
  if (input.committed !== result.query)
    setInput({
      value: input.value === input.committed ? result.query : input.value,
      committed: result.query,
    });
  const query = normalizeSiteSearch({ q: input.value }).query;
  useEffect(() => {
    if (query === result.query) return;
    const timer = setTimeout(() => {
      startTransition(() =>
        router.replace(siteSearchHref({ q: query }), { scroll: false }),
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [query, result.query, router]);
  const { records, total, page, pageSize } = result;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return (
    <>
      <label className="search-field">
        <Search size={20} />
        <span className="sr-only">Search the municipal website</span>
        <input
          value={input.value}
          maxLength={200}
          onChange={(e) =>
            setInput({ value: e.target.value, committed: result.query })
          }
          placeholder="Search services, news, ordinances, and resolutions…"
        />
      </label>
      <p
        className="results-count"
        aria-live="polite"
        aria-busy={pending || query !== result.query}
      >
        {result.query
          ? `${total} results found`
          : "Enter a keyword to search the municipal portal."}
      </p>
      {records.length ? (
        <div className="document-list">
          {records.map((r) => (
            <Link
              href={r.href}
              key={`${r.category}-${r.id}`}
              className="document-card"
              prefetch={false}
            >
              <div className="document-content">
                <span className="eyebrow">{r.category}</span>
                <h2>{r.title}</h2>
                <p className="body-copy">{r.description}</p>
              </div>
              <ArrowUpRight size={20} />
            </Link>
          ))}
        </div>
      ) : result.query ? (
        <EmptyState />
      ) : (
        <div className="branch-links">
          <Link href="/services" prefetch={false}>
            Public services
          </Link>
          <Link href="/legislative/ordinances" prefetch={false}>
            Ordinances
          </Link>
          <Link href="/news" prefetch={false}>
            News & updates
          </Link>
        </div>
      )}
      {pageCount > 1 && (
        <nav className="branch-links" aria-label="Search results pagination">
          {page > 1 && (
            <Link
              prefetch={false}
              scroll={false}
              href={siteSearchHref({ q: result.query, page: String(page - 1) })}
            >
              Previous page
            </Link>
          )}
          <span aria-current="page">
            Page {page} of {pageCount}
          </span>
          {page < pageCount && (
            <Link
              prefetch={false}
              scroll={false}
              href={siteSearchHref({ q: result.query, page: String(page + 1) })}
            >
              Next page
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
