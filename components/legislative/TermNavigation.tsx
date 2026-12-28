"use client";

import {
  createContext,
  useContext,
  useTransition,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { SkeletonCard, SkeletonLines } from "@/components/shared/PageSkeleton";

const TermNavigationContext = createContext<{
  pending: boolean;
  navigate: (href: string) => void;
} | null>(null);

export function useTermNavigation() {
  const context = useContext(TermNavigationContext);
  if (!context) throw new Error("Term controls require TermNavigation.");
  return context;
}

export function TermNavigation({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <TermNavigationContext.Provider
      value={{
        pending,
        navigate: (href) => {
          startTransition(() => router.push(href, { scroll: false }));
        },
      }}
    >
      <div className="term-navigation" data-pending={pending}>
        {children}
      </div>
    </TermNavigationContext.Provider>
  );
}

export function TermResults({
  children,
  variant = "table",
}: {
  children: ReactNode;
  variant?: "table" | "cards" | "dashboard";
}) {
  const { pending } = useTermNavigation();
  return (
    <>
      <div
        role="status"
        aria-label={pending ? "Loading term records" : undefined}
      >
        {pending && <p className="term-loading-label">Loading term records…</p>}
      </div>
      <div className="term-results" aria-busy={pending}>
        {pending ? (
          <div
            className={`term-loading term-loading-${variant}`}
            aria-hidden="true"
          >
            <div aria-hidden="true">
              {variant === "cards" ? (
                <div className="loading-cards loading-cards-3">
                  {[0, 1, 2].map((key) => (
                    <SkeletonCard key={key} />
                  ))}
                </div>
              ) : (
                <>
                  {variant === "dashboard" && (
                    <div className="admin-skeleton-cards">
                      {[0, 1, 2].map((key) => (
                        <div className="skeleton-panel" key={key}>
                          <div className="skeleton skeleton-eyebrow" />
                          <div className="skeleton skeleton-title" />
                          <SkeletonLines />
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="skeleton-panel">
                    <div className="skeleton skeleton-toolbar" />
                    {[0, 1, 2, 3, 4].map((key) => (
                      <div className="skeleton-table-row" key={key}>
                        <div className="skeleton skeleton-line" />
                        <div className="skeleton skeleton-line" />
                        <div className="skeleton skeleton-link" />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          children
        )}
      </div>
    </>
  );
}

export function TermControls({ children }: { children: ReactNode }) {
  const { pending } = useTermNavigation();
  return (
    <div className="term-controls" inert={pending}>
      {children}
    </div>
  );
}

// Preserve GET URLs and Apply behavior while keeping term changes in-app.
export function TermFilterForm({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const pathname = usePathname();
  const { pending, navigate } = useTermNavigation();
  return (
    <form
      className={className}
      method="get"
      onSubmit={(event) => {
        event.preventDefault();
        const params = new URLSearchParams();
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === "string") params.append(name, value);
        }
        params.delete("page");
        params.delete("historicalPage");
        navigate(`${pathname}?${params}`);
      }}
    >
      <fieldset className="term-filter-fields" disabled={pending}>
        {children}
      </fieldset>
    </form>
  );
}
