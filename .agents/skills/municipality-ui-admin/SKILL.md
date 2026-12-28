---
name: municipality-ui-admin
description: Refine Pinamungajan public/admin layouts, department cards/pages, navigation presentation, legislative tables, accessibility and responsive styling. Pair with departments-rbac only when visibility or access rules change.
---
# Municipal UI

Preserve the established restrained government design: readable typography, clear hierarchy, spacing, contrast, keyboard access and responsive layouts. Reuse current components/styles before creating variants.

- Dates: use full `Month day, year` for user-visible dates, including Legislative Term ranges (for example, `July 1, 2025 – June 30, 2028`), tables, details, help and validation messages. Reuse `formatDate` from `lib/utils.ts` for display and `components/admin/DateInput.tsx` for date entry. Keep date-only values in ISO `YYYY-MM-DD` for storage, comparisons, submitted values, CSV interchange and `<time dateTime>` attributes; preserve the calendar day when formatting.

- Keep public Header/Footer within `app/(public)`. Login and Admin/Superadmin use their own layouts. No public login button or hyperlink; login is reached by URL.
- Directory: reuse DepartmentGrid and DepartmentImage for database name/acronym, image, description and `/departments/[slug]` links; keep the shared missing/broken-image placeholder. Include head details only when the requested design needs them.
- Detail: preserve the current shared layout: identity hero; head photo left and title/name/description right (stack on mobile); body; NewsGrid; ProgramGrid; DepartmentContacts. Use current-record values, hide empty contact groups and use existing empty states. Do not replace this with an older generic section order.
- Detail page titles: keep heading blocks compact with moderate responsive type sizes and tight vertical padding/margins so the title and surrounding whitespace do not dominate the viewport. Keep landing-page heroes intentional; do not shrink every hero to match a dense detail page.
- Leadership: reuse LeadershipSection/OfficialGrid for current officials; use database department/head records when adding department leadership cards. Do not invent people or silently replace the existing official-based section. Directory View All links go to `/departments`.
- News/program cards: reuse NewsCard/NewsGrid and ProgramGrid with compact previews. Clamp titles to about 2–3 lines and excerpts/descriptions to about 3 lines, showing ellipsis for overflow. Keep a visible `Read full story` (news) or `View more` (programs) link to the full detail page, including when the preview is truncated. Preserve complete stored content and existing data/access rules; verify the link remains keyboard accessible and visible on small screens.
- `Your offices` uses assigned database short names/names without redundant branch prefixes. Admin and Superadmin share `OfficesNav` expandable office menus; Legislative Access remains one office with its permitted modules nested beneath it. Reuse AdminShell/SidebarNav and breadcrumbs. Use [departments-rbac](../departments-rbac/SKILL.md) for visibility decisions.
- Legislative/session tables: give titles the broadest column and keep metadata/actions compact. Collapse source hard line breaks into spaces for previews, clamp long titles to 2-3 lines with ellipsis, and keep a visible, keyboard-accessible `View record` link to the complete record. Preserve full stored/legal text and its detail view. Check mobile overflow, focus behavior and desktop readability.

Inspect `app/globals.css`, `app/staff.css` and affected components. Validate relevant public/admin browser scenarios; review desktop/mobile screenshots when layout changes. Pure styling does not require loading database references.

## Admin loading feedback

- Keep skeleton loading feedback for `/admin` initial loads and nested page transitions. Reuse `AdminSkeleton`, `AdminTableSkeleton`, and `AdminFormSkeleton` from `components/shared/PageSkeleton.tsx`; choose dashboard, list/table, or form shapes to match the destination.
- Put `loading.tsx` at the relevant route segment, including content collections and create/edit pages. A root admin loading boundary alone may remain shared across sibling navigation. Keep navigation interactive while page content loads. Do not add artificial production delays just to display a skeleton; cached pages can open immediately.
- Preserve the protected layout Suspense fallback and StaffSessionBoundary session-check skeleton. Loading feedback must not bypass authorization or obscure authentication errors.
- Skeletons use a single accessible loading status, decorative shapes hidden from assistive technology, responsive geometry, and the shared reduced-motion-aware animation in `app/globals.css`.
- Verify slow transitions with the opt-in Supabase transport fixture latency in `playwright.loading.config.ts`, including skeleton-to-content replacement, desktop/mobile overflow, and reduced motion. No live database latency should be introduced.

## Legislative Term switching

- Give term navigation on both public and staff pages immediate loading feedback, including query-only changes on the same route. Wrap the controls and their records in `TermNavigation`; use `TermSelector` for immediate selection or `TermFilterForm` for filters with an Apply button. Preserve other filters and the office, and reset pagination when changing terms.
- Wrap dependent records, totals and actions in `TermResults`, choosing table, cards or dashboard skeletons to match the view. Keep the page heading and filter controls visible; hide stale totals while pending. Use `TermControls` to temporarily disable filters or links that contain the old term. Keep `TermNavigation` mounted across query changes; key uncontrolled filter forms by committed filter values so Back and Forward restore matching controls. Term assignment fields inside an editor remain local form controls and do not navigate.
- Show the progress cursor throughout the page only while a term navigation is pending. Reuse the shared `.skeleton` animation and its reduced-motion rule. Keep one accessible `Loading term records` status outside the `aria-busy` results region so it can be announced immediately, and restore usable content and the normal cursor on completion, errors or navigation away. Do not add artificial production delays; cached transitions may finish immediately.
- Verify public directories and staff dashboards/lists, including document filters with Apply, using the opt-in latency in `playwright.term-loading.config.ts`. Check skeleton replacement, retained filters, pagination reset, cursor cleanup, keyboard access, reduced motion, and desktop/mobile overflow.
