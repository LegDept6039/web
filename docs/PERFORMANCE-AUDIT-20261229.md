# Website performance audit — December 29, 2026

The audit confirmed redundant reads, oversized responses and speculative per-record CMS requests. The fixes below were measured against the original production build with the same isolated corpus. All 144 before/after navigations succeeded. Hosted production improvements remain unmeasured. After the user reported running migrations 048 and 049 on January 1, 2027, read-only hosted API checks confirmed that all three new views are available and their queries return valid results. Direct SQL migration-history and index-catalog verification remain unavailable.

## Measurement boundaries

The browser baseline used the existing production Next.js build, `0B25qPWWGMmcsVOvqFSzj`, before application changes. It contains 72 successful full page navigations: 24 public/CMS routes, three observations each, headless Chrome at 1440 × 1000. Every navigation returned HTTP 200 with no browser or harness errors. The benchmark includes the homepage, news/list/detail, departments/list/detail, Ordinances/list/detail, Resolutions/list/detail, Sessions/list/detail, Officials, Committees, Legislative Dashboard, six CMS lists and four CMS editors.

The Supabase transport is an isolated synthetic fixture: 1,500 resolutions, 600 ordinances, 120 sessions, 60 Legislative officials, 50 committees, 90 municipal documents and 80 news articles. It imposes 35 ms latency on each REST, RPC and authentication call. Requested column projections are emulated before recording response bytes. No hosted records, permissions or RLS settings are changed by this harness.

Reported calls are HTTP backend requests, not PostgreSQL statement counts. REST, RPC and authentication calls are separate. An exact count, a relational select or an RLS check can execute additional database work that HTTP instrumentation cannot count. A duplicate is an identical HTTP method and URL in one measurement window; some duplicates belong to independent Next link prefetch requests that still need authorization.

Content-ready timing starts immediately before full navigation and ends when populated page content is visible, plus two animation frames. The accounting window ends after network-idle plus 100 ms and includes shared layouts, metadata and natural link prefetch. Native TTFB, DOMContentLoaded, load and observed LCP, actual browser transferred bytes, request metadata and all individual runs are retained in the raw JSON. CMS navigation reuses its signed-in browser tab to preserve tab-session protection. Fixture login is outside the measurement window.

Next.js streams an early response shell. A small TTFB can therefore precede the database result and populated page by hundreds of milliseconds; it must not be described as the time to finish loading the page.

DB JSON bytes are decoded fixture responses, excluding authentication response bodies and including RPC JSON. Browser transferred bytes are actual local HTTP encoded CDP measurements, including response overhead, scripts, images and prefetch. Neither is a claim about compressed hosted Supabase traffic. The first measured visit to a route can include local route warm-up. Three trials do not establish field p75/p95 performance.

## Measured results

The Ordinances list decreased from 11 to three REST requests and from 8,022,904 to 11,183 decoded database-response bytes, a 99.86% reduction. Its median populated-content time changed from 1,176 to 454 ms. Resolutions decreased from nine to three REST requests, 43,424 to 11,643 bytes, and 711 to 434 ms. Department detail decreased from 199,944 to 41,799 bytes and 507 to 491 ms; the news list decreased from 1,394,442 to 55,867 bytes, although its median content-ready time increased from 476 to 579 ms.

CMS list/dashboard record-action prefetch changed from 378 requests to zero across the measured navigations, with a separate successful Edit-click check. CMS Committee Workspace decreased from 800,459 to 23,196 database-response bytes, but its median content-ready time increased from 1,203 to 1,551 ms. The Legislative Dashboard changed from 1,622 to 1,607 ms. These observations support lower request and payload costs; they do not demonstrate a universal page-loading improvement.

Sessions decreased from 284,795 to 38,435 database-response bytes, while its content-ready median increased from 479 to 585 ms. Its after observations were 386, 585 and 4,162 ms; the slow observation is retained. Captured database response-header latencies stayed below 51 ms for that navigation and no recorded browser request exceeded 500 ms. No CPU trace was captured, so that outlier's cause is unassigned. The complete tables include slower, unchanged and faster routes, plus each content-ready minimum and maximum.

## Confirmed changes

- Replaced the Superadmin Users directory's per-user membership reads with a bounded batch for the displayed page. The existing Superadmin guard and authenticated RLS client remain in place.
- Batched CSV author, co-author, committee and session references; read terms once per import. Every record still checks office, term, SB role and any supplied session date before insertion. Reads follow lower server row caps and failures reject the operation.
- Canonicalized public request-cache arguments so separately constructed equivalent filter objects share one render-time read. CMS identity and office-context checks also share one render-time result. Write actions bypass those caches; new requests recheck live identity, sessions, password resets and permissions.
- Replaced full-directory detail lookups with filtered single-record reads. News cards omit bodies and galleries; CMS tables omit unused content and attachment fields. Document views join only their referenced names, and editor options load only the relation tables that the editor uses.
- Added server-side Ordinances and Sessions pagination, thin list records, selected-term roster queries, grouped year options and bounded global search. Existing literal search, displayed number/year, authorship and term behavior are covered by regression tests. Independent default All-terms archive and term reads run together.
- Disabled speculative document-record and CMS row-action prefetch. Actual clicks retain the normal route and authorization checks. Source/layout navigation and useful pagination prefetch can still produce independent requests.
- Prepared migration 048's live invoker year view and six plan-confirmed partial indexes, plus migration 049's invoker search projections. No existing row, relationship, policy, ownership guard, timestamp, permission or attachment is rewritten, and no dependency was added.

The code review covered query loops and collection/detail adapters across public routes and CMS modules. The 24-route browser sample measures the principal affected modules; it is not a claim that every URL, permission state or content combination was timed. Existing numbered-document author joins and the four parallel scoped session-detail reads already avoid per-record N+1 queries and were retained.

<!-- BEGIN:browser-comparison -->

## Before and after browser measurements

Medians from three observations per route and phase; content-ready values also show the minimum–maximum range in parentheses. There are 24 routes and 72 navigations per phase. Before build: `0B25qPWWGMmcsVOvqFSzj`. After build: `kDb6UyAq9VnE9UC6ba21W`. The same synthetic corpus and 35 ms transport delay were used in both phases. Changes in these local measurements do not predict a hosted production percentile. Natural prefetch is included.

### Public pages

| Page | REST / RPC / Auth calls before → after | Duplicate calls | DB JSON bytes | TTFB ms | Content ready ms | Browser transferred bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| home | 7 / 0 / 0 → 7 / 0 / 0 | 0 → 0 | 22,130 → 16,214 | 38 → 35 | 597 (536–940) → 886 (488–970) | 517,707 → 518,067 |
| news | 15 / 0 / 0 → 8 / 0 / 0 | 12 → 0 | 1,394,442 → 55,867 | 23 → 24 | 476 (439–518) → 579 (462–685) | 46,483 → 45,182 |
| news-detail | 3 / 0 / 0 → 3 / 0 / 0 | 0 → 0 | 199,536 → 4,884 | 23 → 28 | 413 (398–413) → 474 (411–666) | 35,309 → 35,692 |
| departments | 3 / 0 / 0 → 3 / 0 / 0 | 0 → 0 | 1,555 → 1,555 | 30 → 21 | 414 (397–424) → 482 (385–596) | 32,462 → 32,446 |
| department-detail | 8 / 0 / 0 → 7 / 0 / 0 | 1 → 0 | 199,944 → 41,799 | 23 → 18 | 507 (457–757) → 491 (466–733) | 37,599 → 37,586 |
| resolutions | 9 / 0 / 0 → 3 / 0 / 0 | 0 → 0 | 43,424 → 11,643 | 36 → 22 | 711 (577–1,384) → 434 (424–552) | 50,915 → 40,679 |
| resolution-detail | 1 / 0 / 0 → 1 / 0 / 0 | 0 → 0 | 2,653 → 2,653 | 35 → 21 | 428 (378–468) → 484 (441–572) | 36,463 → 36,451 |
| ordinances | 11 / 0 / 0 → 3 / 0 / 0 | 8 → 0 | 8,022,904 → 11,183 | 30 → 25 | 1,176 (801–1,917) → 454 (445–575) | 69,935 → 35,226 |
| ordinance-detail | 2 / 0 / 0 → 1 / 0 / 0 | 0 → 0 | 1,604,532 → 2,651 | 21 → 26 | 443 (384–502) → 475 (382–589) | 33,037 → 33,022 |
| sessions | 8 / 0 / 0 → 8 / 0 / 0 | 0 → 0 | 284,795 → 38,435 | 29 → 20 | 479 (443–602) → 585 (386–4,162) | 44,435 → 44,412 |
| session-detail | 6 / 0 / 0 → 5 / 0 / 0 | 1 → 0 | 4,520 → 2,264 | 94 → 20 | 482 (428–615) → 523 (392–577) | 32,353 → 30,778 |
| officials | 2 / 0 / 0 → 2 / 0 / 0 | 0 → 0 | 131,516 → 43,996 | 28 → 22 | 420 (408–549) → 574 (535–577) | 34,093 → 32,338 |
| committees | 3 / 0 / 0 → 3 / 0 / 0 | 0 → 0 | 246,880 → 101,649 | 31 → 20 | 440 (438–481) → 512 (413–513) | 33,094 → 32,529 |

### CMS pages

| Page | REST / RPC / Auth calls before → after | Duplicate calls | DB JSON bytes | TTFB ms | Content ready ms | Browser transferred bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| cms-dashboard | 19 / 14 / 28 → 19 / 8 / 27 | 47 → 41 | 82,712 → 80,163 | 112 → 96 | 1,622 (1,513–1,713) → 1,607 (1,434–1,621) | 48,035 → 46,492 |
| cms-resolutions | 15 / 14 / 49 → 15 / 8 / 24 | 68 → 38 | 302,342 → 10,684 | 82 → 109 | 1,583 (1,438–1,798) → 1,608 (1,394–1,624) | 83,715 → 50,233 |
| cms-ordinances | 15 / 14 / 49 → 15 / 8 / 23 | 68 → 37 | 280,510 → 10,572 | 103 → 88 | 1,631 (1,471–1,652) → 1,459 (1,436–1,644) | 79,297 → 44,449 |
| cms-sessions | 15 / 14 / 46 → 15 / 8 / 27 | 65 → 41 | 65,189 → 8,140 | 122 → 81 | 1,530 (1,520–1,692) → 1,372 (1,362–1,581) | 73,691 → 48,531 |
| cms-officials | 15 / 14 / 43 → 15 / 8 / 23 | 62 → 37 | 53,536 → 6,827 | 144 → 97 | 1,561 (1,415–1,579) → 1,486 (1,445–1,566) | 70,263 → 43,793 |
| cms-committees | 19 / 14 / 38 → 17 / 8 / 21 | 57 → 35 | 800,459 → 23,196 | 94 → 100 | 1,203 (1,145–1,653) → 1,551 (1,432–1,646) | 64,267 → 43,066 |
| cms-documents | 15 / 14 / 48 → 15 / 8 / 23 | 67 → 37 | 302,266 → 10,608 | 83 → 70 | 1,461 (1,449–1,681) → 1,382 (1,355–1,556) | 71,830 → 44,942 |
| cms-resolution-edit | 18 / 14 / 29 → 18 / 8 / 29 | 48 → 43 | 685,312 → 42,773 | 97 → 98 | 1,599 (1,468–1,885) → 1,449 (1,368–1,499) | 85,467 → 85,311 |
| cms-ordinance-edit | 18 / 14 / 30 → 18 / 8 / 29 | 49 → 43 | 685,310 → 42,771 | 92 → 73 | 1,542 (1,463–1,550) → 1,440 (1,367–1,522) | 50,454 → 48,954 |
| cms-official-edit | 24 / 16 / 30 → 21 / 10 / 32 | 56 → 53 | 682,565 → 6,979 | 101 → 66 | 1,477 (1,421–1,571) → 1,458 (1,283–1,502) | 51,844 → 51,248 |
| cms-session-edit | 18 / 14 / 29 → 15 / 8 / 30 | 48 → 44 | 680,252 → 5,732 | 78 → 106 | 1,464 (1,425–1,507) → 1,448 (1,381–1,550) | 48,841 → 47,629 |

The previously observed per-record CMS View/Edit RSC requests during list/dashboard loading changed from 378 to 0 across the measured navigations. The separate functional check in `after-cms-click.json` verifies that clicking Edit still opens the populated editor; this check is outside every performance window.

### Native browser loading metrics

| Page | DOMContentLoaded ms before → after | Load ms | Last observed LCP ms | DB HTTP response headers ms |
| --- | ---: | ---: | ---: | ---: |
| home | 226 → 308 | 279 → 416 | 564 → 824 | 63 → 51 |
| news | 145 → 160 | 147 → 170 | 460 → 576 | 58 → 40 |
| news-detail | 124 → 156 | 136 → 168 | 384 → 456 | 43 → 42 |
| departments | 124 → 116 | 141 → 117 | 380 → 428 | 44 → 40 |
| department-detail | 276 → 296 | 282 → 305 | 460 → 436 | 52 → 43 |
| resolutions | 586 → 172 | 648 → 180 | 664 → 416 | 51 → 55 |
| resolution-detail | 143 → 136 | 150 → 138 | 404 → 428 | 45 → 41 |
| ordinances | 865 → 169 | 869 → 181 | 1,044 → 420 | 147 → 48 |
| ordinance-detail | 235 → 129 | 236 → 131 | 396 → 424 | 66 → 48 |
| sessions | 147 → 140 | 149 → 142 | 452 → 500 | 46 → 40 |
| session-detail | 238 → 151 | 239 → 269 | 464 → 436 | 61 → 45 |
| officials | 128 → 264 | 136 → 269 | 404 → 528 | 38 → 39 |
| committees | 164 → 272 | 175 → 291 | 420 → 448 | 52 → 43 |
| cms-dashboard | 699 → 672 | 702 → 673 | 1,284 → 1,192 | 44 → 45 |
| cms-resolutions | 685 → 640 | 686 → 641 | 1,264 → 1,144 | 45 → 42 |
| cms-ordinances | 682 → 550 | 683 → 550 | 1,212 → 1,032 | 44 → 42 |
| cms-sessions | 643 → 498 | 645 → 500 | 1,260 → 1,068 | 45 → 43 |
| cms-officials | 620 → 583 | 621 → 584 | 1,328 → 1,060 | 44 → 42 |
| cms-committees | 725 → 621 | 725 → 625 | 1,168 → 1,164 | 44 → 43 |
| cms-documents | 579 → 505 | 581 → 506 | 1,096 → 1,028 | 44 → 42 |
| cms-resolution-edit | 694 → 583 | 698 → 585 | 1,228 → 1,196 | 44 → 42 |
| cms-ordinance-edit | 640 → 580 | 641 → 584 | 1,056 → 1,048 | 45 → 43 |
| cms-official-edit | 623 → 538 | 623 → 540 | 1,020 → 1,100 | 43 → 42 |
| cms-session-edit | 597 → 538 | 597 → 540 | 1,052 → 1,024 | 44 → 42 |

DB HTTP response headers are the median observed REST/RPC request latency, including the imposed 35 ms transport delay and local fixture work. They do not measure PostgreSQL execution time. Complete raw observations, request/row counts, decoded DB bytes, native timings and browser transfer metadata are in `outputs/performance-audit-20261229/baseline.json`, `after.json` and `summary.json`. The detailed generated report is `report.md` in that directory. No rerender or field Core Web Vitals percentile is inferred from these three observations.

<!-- END:browser-comparison -->

## CSV import preflight

The real preflight implementation was executed with an isolated Supabase transport double before and after the change. These are preflight reads only; no SQL insert, hosted import or browser load timing is represented. Each request had a fixed 2 ms imposed transport delay. Timings are single observations and should not be treated as production benchmarks.

| Rows | Distinct author references | Requests before → after | Decoded JSON bytes before → after | Local preflight ms before → after |
| --- | --- | ---: | ---: | ---: |
| 1 | No | 4 → 4 | 24,324 → 291 | 38.33 → 25.51 |
| 25 | No | 28 → 4 | 26,124 → 291 | 423.30 → 29.43 |
| 100 | No | 103 → 4 | 31,749 → 291 | 1,546.81 → 46.06 |
| 1 | Yes | 4 → 4 | 24,324 → 291 | 16.53 → 11.82 |
| 25 | Yes | 52 → 4 | 317,523 → 3,306 | 796.76 → 21.81 |
| 100 | Yes | 202 → 4 | 1,233,798 → 12,756 | 3,045.36 → 34.26 |

Raw evidence: `document-import-before.json` and `document-import-after.json` in the output directory. Reference validation remains active; batching changes how required reference records are fetched.

## Users directory membership reads

The real captured pre-change `readOfficeAccess` helper was called for each visible user, then compared with the new `readOfficeAccessDirectory` helper using the same isolated authenticated-client transport double. This measures only membership-query requests and projected JSON response bytes. It excludes the unchanged page authentication, superadmin guard, office-context reads, actual SQL/HTTP timing and browser loading. Foreign-user records are present in the fixture and are excluded by both implementations. Every case returned exactly the same requested user/office/permission assignments.

| Visible users | Memberships per user | Simulated server row cap | Membership-query requests before → after | JSON bytes before → after |
| --- | ---: | ---: | ---: | ---: |
| 0 | 3 | 1,000 | 0 → 0 | 0 → 0 |
| 1 | 3 | 1,000 | 1 → 1 | 515 → 392 |
| 25 | 3 | 1,000 | 25 → 1 | 12,875 → 9,776 |
| 25 | 10 | 1,000 | 25 → 2 | 42,858 → 32,585 |
| 25 | 3 | 7 | 25 → 11 | 12,875 → 9,786 |

Batch pagination is bounded by the number of matching membership rows and the server cap, rather than issuing one query per displayed user. It does not assume all results always fit in one response. Raw evidence is `outputs/performance-audit-20261229/users-access-before-after.json`; reproduce using `node scripts/performance/users-access.mjs`. The original source snapshot under `tmp/performance-before` is required to reproduce the before phase; the harness never labels current source as the original.

## Query plans and indexes

An isolated PGlite PostgreSQL experiment modeled the relevant archive columns and existing index shapes through migration 047. It used 75,000 synthetic resolutions, 300 officials, 27 years and nine terms; approximately 80% of records were published and 91% belonged to the Legislative scope. The page query selects list fields with three author LEFT JOINs and uses the real publication/scope/term/year filters, latest-date ordering and LIMIT 25. Exact-count queries were measured separately. Each of four progressively indexed phases contains three repetitions per scenario.

This is a local planner experiment, not a hosted Supabase plan. RLS policies and ownership triggers were not modeled. All observed shared-read block counts were zero; these were memory/cache measurements. CPU and storage behavior differ from hosted PostgreSQL.

| Page query | Local execution ms before → after, median | Shared buffer hits before → after | Selected added index |
| --- | ---: | ---: | --- |
| All terms | 685.963 → 0.874 | 15,009 → 127 | `resolutions_public_date` |
| Current term | 201.343 → 1.203 | 8,354 → 127 | `resolutions_public_term_date` |
| Historical term | 115.394 → 1.088 | 8,344 → 131 | `resolutions_public_term_date` |
| Historical year | 140.228 → 0.998 | 15,963 → 130 | `resolutions_public_year_date` |
| Historical term and year | 120.368 → 0.690 | 16,396 → 130 | `resolutions_public_year_date` |

Confirmed index shapes are `(date_approved DESC, id)`, `(term_id, date_approved DESC, id)` and `(year, date_approved DESC, id)`, each restricted to `published AND content_scope='legislative'`. The unfiltered page changed from scanning 54,545 matching document rows plus top-N sort to an ordered index scan returning 25 rows. The historical-term query still took 120 ms with only the global date index; adding the term/date index removed that scan. The year/date index also changed the historical-year exact count from a sequential scan, 97.438 ms median, to an indexed count, 8.068 ms median.

The unfiltered exact count still scans all matching records: 15,000 shared buffer hits in this experiment. Page pagination does not eliminate that remaining linear work. Indexes were selected from the confirmed query shapes and plans; no speculative text-search extension was added.

`outputs/performance-audit-20261229/archive-query-plans.json` contains all 120 raw `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` plans, SQL, index DDL, repetitions, row counts and phase summaries. Reproduce with `node scripts/performance/archive-plans.mjs`. The experiment does not apply hosted indexes.

## Hosted read-only sample and unavailable measurements

One public hosted Resolutions request returned 25 projected rows, HTTP 206, `Content-Range: 0-24/2749`, 10,536 decoded JSON bytes and 1,697.09 ms response time. It is a single cold read-only sample, not a deployed before/after comparison. The companion plan request returned HTTP 406 / `PGRST107`: the server does not expose the requested PostgreSQL plan media type. Evidence is retained in `hosted-read-profile.json`.

Hosted SQL statement counts, execution plans and actual RLS execution cost could not be measured without SQL credentials or enabled plan access. Vercel cold starts, CDN behavior, regional network conditions, concurrency, production CPU/memory and field Core Web Vitals were not measured. The browser benchmark does not test every possible content size, search phrase or permission combination; regression tests cover behavior separately.

## Attachments and freshness

The fixture deliberately includes PDF references on every seventh numbered document. Across all 144 before/after navigations, including 33 list navigations in each phase, zero PDF or archive/attachment requests were observed. This check concerns automatic page loading; explicitly opening a record or attachment is separate functionality.

Public reads remain fresh and private authorization remains request-scoped. Regression tests verify fresh publication/correction/unpublication, permission revocation, write-action cache bypass, password-reset enforcement and staff tab/session protection. Real local PostgreSQL tests verify invoker visibility and preservation of stored records. The performance migrations do not rewrite existing document, relationship, file reference, ID, ordering value or timestamp data.

## Reproduce the browser measurement

Build the intended phase using `npm.cmd run build`. Start `node scripts/performance/audit-server.mjs baseline 3055`, then in a second terminal run `node scripts/performance/audit-browser.mjs baseline http://127.0.0.1:3055 3`. Stop that owned server before building the after phase and repeat both commands with `after`. Run `node scripts/performance/audit-report.mjs` to generate complete before/after tables and native browser metrics in `outputs/performance-audit-20261229/report.md` and `summary.json`.

The launcher fixes the target to isolated fixture credentials. The profiler refuses to run against a hosted Supabase URL. No real content is changed by either phase.

## Deployment and remaining limits

Migrations `202612290048_legislative_archive_reads.sql` and `202612290049_public_site_search.sql` were prepared/tested locally and initially handed off without applying them. The user subsequently reported running them on January 1, 2027. At 4:52 PM Asia/Manila, anonymous public API checks of `legislative_archive_years`, `portal_search_records` and `ordinance_directory` all succeeded with HTTP 206 and valid paginated results. The checks exercised archive-year filtering, global search and ordinance search using the application's projections and ordering. Raw evidence is `outputs/performance-audit-20261229/hosted-migration-verification-20270101.json`.

This confirms live view availability and query behavior, not SQL migration-history entries or the six indexes' catalog definitions. The verification used only GET requests with the public key and made no data/schema changes. These single response-time observations are availability checks, not a deployed before/after performance comparison. The migrations add live read projections and indexes without importing or modifying content. Global server search requires migration 049; the earlier missing-view fallbacks remain for staged deployments of the year and ordinance-search projections.

Migration 048 uses transactional `CREATE INDEX`, which can block writes until its transaction commits, with a five-second lock-acquisition timeout and a 120-second statement timeout per statement. The six indexes also add storage and maintenance work on future inserts/updates; the local plan improvements do not establish their exact hosted cost.

Public fetches retain `no-store`, with request-local React deduplication rather than a shared time-to-live cache. A subsequent server request sees CMS or direct-SQL publications, corrections and unpublishing without waiting for cache expiry. No shared staff or permission cache was introduced. Browser history and intentionally retained navigation/pagination prefetch are separate from server request caching.

Remaining costs are explicit: unfiltered exact counts and live grouped-year aggregation still depend on matching table size. The Legislative Dashboard still aggregates minimal authorship IDs from bounded pages, rather than an unmeasured privileged aggregate function. News and service directories retain their existing whole-directory card/filter presentation, with thin news records; selected-term Officials and Committees retain the complete roster needed by their existing UI. No blanket pagination redesign or text-search extension was added without measurements. The new text predicates may still scan matching source rows inside PostgreSQL even though their network responses are bounded.

The comparison does not establish production latency or load capacity. A deployed follow-up should obtain authenticated query plans through an authorized SQL connection, inspect RLS execution cost, and measure real device/network percentiles and concurrent traffic before considering further indexes or caching changes.

## Final checks

The production build, `npm.cmd run typecheck`, `npm.cmd run lint` and `git diff --check` passed. Final application build ID is `kDb6UyAq9VnE9UC6ba21W`, matching the after measurements and separate CMS Edit-click check. No application source changed after that build. Test-only compatibility corrections are described below.

| Check | Result |
| --- | --- |
| Controlled browser measurement | 72 before + 72 after navigations passed; all HTTP 200, no browser/harness errors; zero automatic PDF/attachment requests |
| Final focused data regressions | 48 passed: 41 covering authorization cache, migrations/RLS, imports, Users access, search, routing and departments; seven covering public readers/pagination/overfetch |
| CMS browser regressions | 30 passed: 15 desktop and 15 mobile; content editing/publication, image ownership, permissions, script safety and staff-session protections |
| Public portal browser regressions | 20 passed in a complete clean final-build run: ten desktop and ten mobile; navigation, all main public routes, search, filters, details, responsive tables/cards and attachment-request checks |
| Resolution archive browser regressions | Eight passed across desktop/mobile, including filtering, pagination, navigation and fresh publication/correction/unpublication |
| Session detail browser regressions | Six passed across desktop/mobile, including linked documents and unpublished/foreign/same-day isolation |
| Term and session bulk browser regressions | 20 passed in the final clean run: ten desktop and ten mobile; term defaults/assignment, roster, editing, date ordering, bulk validation and forged-publication rejection |
| Session pagination browser regressions | Four passed across desktop/mobile; every selected-term record appears once, invalid/oversized page requests and empty terms remain usable |

The full data-suite run initially passed 575 of 580 tests. The five failures came from stale VM dependency mocks; those mocks were updated and all affected tests passed targeted reruns, including the final 41-test group above. The complete 580-case suite was not rerun a second time. The focused public-reader tests were also rerun after correcting a missing required field in their new fixture.

Existing browser tests contained outdated module arrays, ambiguous success/error locators, an invalid value assertion on an option element, alphabetical sorting of Month day, year dates and an old session-card expansion expectation. Corrections keep exact expected messages, navigation, content and security assertions. Dates must parse successfully and sort numerically; no case is skipped. CMS subsequently passed its complete 30-case run, and the public portal and term suites each passed complete clean 20-case runs on the final build. Term-suite attempts with loaded stale assertions were interrupted or failed before the final clean run; one also encountered Chromium's workstation-sleep network error. Only the successful final coverage is counted in the table: 88 distinct desktop/mobile browser cases.

Final validation completed January 1, 2027. The workstation suspended and its clock advanced from December 29 to January 1 during later regression work. The session-detail suite exited successfully with all six cases passing, but its aggregate duration is unreliable and is excluded. The before/after performance measurements had already finished before this event. Windows web-server teardown sometimes stalled after all assertions passed; only each runner's verified owned listening Node process was stopped, after which the runner exited successfully. All audit-owned browser servers were stopped after validation.

Migrations 048 then 049 are required before deploying this application version. Their new views became available after the user's January 1 execution and passed the hosted read-only checks above. No application deployment or hosted content modification was performed by the agent.
