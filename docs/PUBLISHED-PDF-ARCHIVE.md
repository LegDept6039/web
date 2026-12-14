# Published PDF archive: Preview rollout

> The automatic picker-based upload extension is documented in [SYNOLOGY-PDF-UPLOADS.md](SYNOLOGY-PDF-UPLOADS.md). With its separate writer configured, staff no longer enter a PDF filename. The extension also permits a configured Production reader after verification. The instructions and status below describe the earlier filename-only Preview rollout.

Records store paths such as `Resolution/2026/RN2212026.pdf`. Staff enter only the PDF filename; the server derives the singular `Resolution` or `Ordinance` folder and record year. One server-only `ARCHIVE_BASE_URL` supplies the shared HTTPS origin. Changing it and redeploying Preview updates every archive link without rewriting records.

Existing uploaded PDF URLs remain intact and their links remain visible. Initially the archive viewer and publication endpoint are enabled only for `VERCEL_ENV=preview`, even if the base variable is set in Production. The previous single-file 221 fallback applies while the archive binding or base configuration is absent/invalid. A configured archive URL takes priority; there is no automatic health fallback for a `404` or `503` from the PC. Verify both new paths before removing the old variable.

## 1. Supabase SQL Editor: migration first

Preview shares Production's database. Review and run **`supabase/migrations/202612030040_legislative_archive_paths.sql`**, once, after migration 039 and before deploying this branch. It adds nullable `archive_path` columns to ordinances/resolutions, type/year/filename checks and published-path indexes. Existing content, PDF URLs, publication states, IDs, timestamps, triggers and RLS policies are preserved. There is no content backfill.

Local PGlite tests apply migrations through 040 and check data/policy/trigger preservation and authorization. This does not apply the hosted migration. Vercel builds never run migrations. The public content adapter selects the new column, so deploying before migration 040 would fail document queries.

The [content-database skill](../.agents/skills/dynamic-content-database/SKILL.md) says, “Do not apply production migrations automatically.” This shared database therefore needs an explicit operator step; no hosted SQL has been run by this change.

## 2. Vercel dashboard: Preview only

1. In the existing `LegDept6039/web` project, open Settings → Environment Variables.
2. Set **`ARCHIVE_BASE_URL`** for **Preview**, preferably restricted to branch `preview/resolution-221-pdf-20261203`. Example: `https://deposit-roles-salon-ham.trycloudflare.com`. Enter the origin, without a filename, query, credentials or fragment. Leave Production unchanged.
3. Keep `ARCHIVE_TEST_PDF_URL` temporarily to preserve the earlier single-file fallback. Remove only its branch-specific Preview value after both new paths work, then redeploy Preview.
4. After migration 040, deploy this branch as Preview. Do not promote it to Production.
5. Keep the existing anonymous-access exception limited to `legislativedept6039-git-preview-69c0cb-legislativedept6039-2219.vercel.app`. The PC needs anonymous access to this domain's `/api/archive/published` endpoint. Staff routes still require staff login.

Environment changes affect new deployments. If a Quick Tunnel hostname changes, update only `ARCHIVE_BASE_URL` and redeploy Preview; leave stored relative paths alone.

### Preview staff sign-in

Staff username sign-in requires all three existing Supabase variables in Preview: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and the server-only `SUPABASE_SERVICE_ROLE_KEY`. Public pages and an enabled login form establish only that the public URL/key are configured. The server uses the administration key to resolve the private username before checking the password. Local `.env.local` values are not uploaded to Vercel.

If the form reports **The sign-in service is unavailable. Please try again later.**, check the Preview administration key and any branch-specific override first. Use the valid existing key for the same Supabase project, without adding a `NEXT_PUBLIC_` prefix. A missing/invalid key, an unavailable private username lookup, or a later reset-status failure can all reach that generic error; the message alone does not prove the password is wrong. A fresh Preview deployment is required after saving environment changes. Do not reset accounts or weaken staff access policies to resolve this configuration issue.

Use the branch URL above for the new CMS field. A deployment-specific hostname stays on its own build. Sign in on the branch hostname; login lands on the dashboard, so reopen the record edit link in the same tab afterward. The archive filename field is immediately below **Year**. It is still displayed, but disabled, for a read-only account.

## 3. Ubuntu VM: verify the two real files

Run in **Ubuntu**, not PowerShell:

```bash
findmnt /mnt/archive
test -f '/mnt/archive/Resolution/2026/RN2212026.pdf' && echo '221 present'
test -f '/mnt/archive/Resolution/2026/RN2322026.pdf' && echo '232 present'
head -c 5 '/mnt/archive/Resolution/2026/RN2212026.pdf'; echo
head -c 5 '/mnt/archive/Resolution/2026/RN2322026.pdf'; echo
```

Both files must exist and start with `%PDF-`. Use the actual PDF for Resolution 232, not a renamed copy of 221. If needed, have the archive operator put the correct files in these exact paths. The folder is **`Resolution`**, singular.

Use `scripts/archive/serve-published-archive.py` from the reviewed Preview branch. In an existing VM checkout, fetch that branch. Alternatively, once the branch is pushed, download the single script:

```bash
mkdir -p "$HOME/published-pdf-test"
curl --fail --show-error --location \
  'https://raw.githubusercontent.com/LegDept6039/web/refs/heads/preview/resolution-221-pdf-20261203/scripts/archive/serve-published-archive.py' \
  --output "$HOME/published-pdf-test/serve-published-archive.py"
python3 --version
```

Python 3.10+ is required. If the repository is private, transfer this exact script from the existing checkout instead. Do not put a token in the script or command.

## 4. Preview staff CMS: attach the two files

Sign in normally on Preview. Edit the existing published records and set **Archive PDF filename (optional)**:

| Record                              | Existing record ID                     | Filename        | Derived saved path              |
| ----------------------------------- | -------------------------------------- | --------------- | ------------------------------- |
| 221-2026, approved October 19, 2026 | `fb491691-4cc8-4dcb-a108-fa931720a8f3` | `RN2212026.pdf` | `Resolution/2026/RN2212026.pdf` |
| 232-2026, approved November 9, 2026 | `0db434e9-2b0d-4b97-b366-9b9b208f019b` | `RN2322026.pdf` | `Resolution/2026/RN2322026.pdf` |

Keep date/year, title, body and authors unchanged. Save through the existing permission-checked form; do not replace an uploaded PDF. These saves add archive bindings to the shared records. The current production app ignores the new field; normal CMS save auditing/timestamps still apply.

Filenames may use ASCII letters/numbers, spaces, dots, dashes, underscores and parentheses, ending in `.pdf`, up to 180 characters. Paths, URLs, traversal and control characters are rejected. Clearing this field removes only the archive binding, preserving uploaded links. An older client omitting the field preserves the filename and aligns its path to a corrected year.

## 5. Ubuntu terminal A: replace the temporary PDF origin

Stop only the previous `serve-resolution-221.py` process with `Ctrl+C` in its terminal to free port 8765. Leave Synology administration, other services and the protected archive tunnel unchanged. Start:

```bash
python3 "$HOME/published-pdf-test/serve-published-archive.py" \
  --root /mnt/archive \
  --publication-url 'https://legislativedept6039-git-preview-69c0cb-legislativedept6039-2219.vercel.app/api/archive/published'
```

Keep this terminal open. It binds only to `127.0.0.1:8765`. Every GET, HEAD and PDF range request makes a fresh anonymous publication check. Only an exact attached path on a currently published legislative record of the correct year is allowed. Staff cookies cannot authorize drafts. Redirects, outages, stale/cached responses and malformed decisions deny access with `503`; the server keeps no old positive allowance.

The origin supports inline PDF ranges, rejects paths outside its root, and has no folder listing or upload interface. Existing public links hosted elsewhere retain their own access behavior; this gate controls only the new PDF origin.

## 6. Ubuntu terminal B: tunnel

Keep the current PDF-only Quick Tunnel if it still points to port 8765. Otherwise start:

```bash
cloudflared tunnel --url http://127.0.0.1:8765
```

Keep this terminal open. If the hostname changes, set its origin as Preview's `ARCHIVE_BASE_URL` and redeploy Preview. Do not point the tunnel at Synology's admin ports or a general filesystem server.

## 7. Windows PowerShell: anonymous checks

Replace the origin if the tunnel changed. These commands send no browser login cookies:

```powershell
$ArchiveOrigin = 'https://deposit-roles-salon-ham.trycloudflare.com'
$PreviewOrigin = 'https://legislativedept6039-git-preview-69c0cb-legislativedept6039-2219.vercel.app'
curl.exe --fail --silent --show-error --get "$PreviewOrigin/api/archive/published" --data-urlencode 'path=Resolution/2026/RN2212026.pdf'
curl.exe --fail --silent --show-error --get "$PreviewOrigin/api/archive/published" --data-urlencode 'path=Resolution/2026/RN2322026.pdf'
curl.exe --silent --show-error --range 0-4 --dump-header - "$ArchiveOrigin/Resolution/2026/RN2212026.pdf"
curl.exe --silent --show-error --range 0-4 --dump-header - "$ArchiveOrigin/Resolution/2026/RN2322026.pdf"
curl.exe --silent --show-error --head "$ArchiveOrigin/"
curl.exe --silent --show-error --head "$ArchiveOrigin/Resolution/2026/"
curl.exe --silent --show-error --head "$ArchiveOrigin/Resolution/2026/Unattached.pdf"
curl.exe --silent --show-error --head "$ArchiveOrigin/admin"
```

Publication checks must return `{"published":true,"path":"Resolution/2026/…pdf"}` with the exact respective paths. PDF checks must return `206`, `Content-Type: application/pdf`, `Content-Range`, `Cache-Control: no-store` and `%PDF-`. Folder/unattached/admin checks must return `404`. `503` means publication could not be verified; restore the endpoint/configuration without bypassing it. No email, login redirect or HTML should appear in PDF responses.

Open both full PDF URLs in fresh Edge InPrivate windows, then both detail pages on desktop and a phone:

```powershell
Start-Process msedge.exe -ArgumentList '--inprivate', "$ArchiveOrigin/Resolution/2026/RN2212026.pdf"
Start-Process msedge.exe -ArgumentList '--inprivate', "$ArchiveOrigin/Resolution/2026/RN2322026.pdf"
Start-Process msedge.exe -ArgumentList '--inprivate', "$PreviewOrigin/legislative/resolutions/fb491691-4cc8-4dcb-a108-fa931720a8f3"
Start-Process msedge.exe -ArgumentList '--inprivate', "$PreviewOrigin/legislative/resolutions/0db434e9-2b0d-4b97-b366-9b9b208f019b"
```

Each detail should embed its own file below the details and offer **Open PDF in new tab**. On a phone that cannot embed PDFs, that link must work anonymously. Verify existing attachment links, Back to resolutions and no horizontal overflow. Test unpublishing/rebinding with local fixtures rather than unpublishing shared production records.

## 8. Completion and stopping

Local checks on December 3, 2026: production build, TypeScript and ESLint passed; 14 new path/database tests and all 25 archive-server tests passed. Browser evidence uses isolated Supabase responses and sample PDFs, not the office files. See `outputs/archive-path-preview-20261203/local-browser-verification.json` for the precise browser run status and desktop/mobile captures.

The first read-only hosted readiness check found `archive_path` absent on both tables (PostgreSQL `42703`). The user then applied migration 040 and confirmed the Preview base variable and both real files. A second anonymous database check verified the new column exists on both tables; 221 and 232 remain published with the correct dates and empty archive bindings. Preview commit `adff465` deployed successfully. The nested URLs previously returned `404`, while the old flat `/RN2212026.pdf` returned `206 application/pdf`. CMS access then hit the generic sign-in service error; a fresh-browser diagnostic reproduced it with one synthetic nonexistent username and no real staff login attempt. Read-only checks using the local configuration passed Auth health, the admin API and required staff tables. The actual Preview configuration still needs checking; see the staff sign-in guidance above. CMS filename saves, the PC server update and two real-file checks remain pending. The agent has not changed hosted records or run hosted SQL.

Record actual hosted desktop/mobile results for both real files before considering Production. Local fixture tests do not verify the Synology files or deployed tunnel. The code's Preview-only guard needs a deliberate reviewed change for any later production rollout. No production promotion is part of this test.

To pause, stop only these two Ubuntu processes. Removing an archive filename denies its path on the next request unless another published record attaches that same file. Keep the additive database columns while deployed code selects them.

Local verification from the project root:

```powershell
npx.cmd playwright test --config playwright.data.config.ts archive-path.spec.ts document-archive-paths.spec.ts
python -m unittest discover -s tests/archive -p 'test_*.py' -v
npm.cmd run build
npx.cmd playwright test --config playwright.archive-path.config.ts
```
