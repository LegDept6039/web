"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { type LegislativeTerm, termDisplayName } from "@/lib/legislative/terms";
import { formatDate } from "@/lib/utils";
import { useTermNavigation } from "./TermNavigation";
export function TermSelector({
  terms,
  selected,
  today,
  compact = false,
}: {
  terms: LegislativeTerm[];
  selected: string;
  today: string;
  compact?: boolean;
}) {
  const { pending, navigate } = useTermNavigation();
  const pathname = usePathname();
  const params = useSearchParams();
  const term = terms.find((t) => t.id === selected);
  return (
    <div className={`term-selector${compact ? " term-selector-compact" : ""}`}>
      <label>
        Legislative Term
        <select
          aria-label="Legislative Term"
          value={selected}
          disabled={pending}
          onChange={(event) => {
            const next = new URLSearchParams(params.toString());
            next.set("term", event.target.value);
            next.delete("page");
            next.delete("historicalPage");
            navigate(`${pathname}?${next}`);
          }}
        >
          <option value="none" disabled>
            No current term
          </option>
          {terms.map((t) => (
            <option key={t.id} value={t.id}>
              {termDisplayName(t, today)}
            </option>
          ))}
          <option value="unassigned">Unassigned historical records</option>
        </select>
      </label>
      {term && (
        <p>
          <time dateTime={term.start_date}>{formatDate(term.start_date)}</time>
          {" – "}
          <time dateTime={term.end_date}>{formatDate(term.end_date)}</time>
        </p>
      )}
      {selected === "none" && (
        <p>
          No Legislative Term covers today. Choose a historical term to browse
          its records.
        </p>
      )}
    </div>
  );
}
