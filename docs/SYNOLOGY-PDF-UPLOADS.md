# Synology PDF upload rollout

This extends migration 040's existing `archive_path` columns; no additional database migration or backfill is required. Existing `pdf_url` attachments and staff authentication/RLS stay intact. The application enables archive reading in Preview and Production only when a valid `ARCHIVE_BASE_URL` is configured. Upload controls require the separate writer URL and token as well. Configure and verify Preview before activating `legislativedept6039.vercel.app`.

## CMS behavior

Use the existing PDF attachment picker. Staff enter the document number and year in their existing fields; there is no second filename field when the writer is configured. The destination appears before saving:

| Type       | Number     | Year | Destination                     |
| ---------- | ---------- | ---- | ------------------------------- |
| Resolution | `221-2026` | 2026 | `Resolution/2026/RN2212026.pdf` |
| Resolution | `232-2026` | 2026 | `Resolution/2026/RN2322026.pdf` |
| Ordinance  | `003-2026` | 2026 | `Ordinance/2026/ON0032026.pdf`  |

Leading zeros are retained. Only the matching terminal `-YEAR` is removed; a mismatching year is rejected. Letters and single internal dashes in official numbers are preserved. Unsupported numbering characters produce a PDF validation error rather than silently changing the official number or selecting another file. Ordinary record edits and legacy links remain available.

For a PDF already on Synology, click **Check for existing archive PDF**, then **Link existing archive PDF**, then **Save record**. Nothing is uploaded or overwritten. For a new PDF, select it with the existing picker and click **Save record**. If the expected destination exists, check it and explicitly tick the replacement confirmation. Confirmation is tied to that path and its current SHA256; changing the file or destination clears confirmation. An intervening change requires checking again.

The browser stages up to 10 MB in the existing private Supabase staging bucket. The permission-checked Save action validates the bytes and forwards them to the authenticated writer. Browser requests never contain the writer token. Existing uploads for other document types retain their original flow. An unset writer configuration preserves the prior attachment workflow during installation.

## Reader and writer separation

| Service                      | Local address    | Access                                                           | Filesystem rights                                                                   |
| ---------------------------- | ---------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `serve-published-archive.py` | `127.0.0.1:8765` | Anonymous HTTPS PDF-only tunnel                                  | Read only                                                                           |
| `serve-archive-upload.py`    | `127.0.0.1:8766` | Separate HTTPS origin; server-only Bearer token on every request | Write only the `Resolution` and `Ordinance` trees, plus its private state directory |

Both services reject directory listings and paths outside their allowed formats. The public reader checks `/api/archive/published` anonymously on each GET, HEAD and range request, with no shared positive cache. Only attached PDFs on currently published Legislative records are served. Database outages deny access. Synology administration, the rest of the archive, drafts, state and backups must not be tunnel targets.

The writer stages privately, compares the existing revision, retains a private backup, then atomically activates. A hidden per-file pending marker makes the reader return 503 until the database save succeeds and the writer finalizes. A known failed database save rolls back the file. Service/connection interruption can leave a pending transaction requiring operator recovery; it must never be guessed away or automatically expired. The old bytes remain available in private backup.

## Operator sequence: give one step at a time

The assistant should request the next command only after the previous result is known. Do not paste secrets into chat. These are deployment tasks, not additional production SQL.

1. **Ubuntu:** check that the read-only reader script and both real PDFs exist. If a loopback curl says connection refused, nothing is reachable on port 8765 in that VM. Verify the VM and start the reader before changing Vercel. If the script is missing, download the reviewed script from this branch. Keep PDF 232's actual document, never a renamed copy of 221.
2. **Synology/Ubuntu:** prepare a dedicated non-administrator upload identity. Grant write access only to the `Resolution` and `Ordinance` archive subfolders; no Synology administration rights or access to other shares. The reader identity must remain read only. Inspect the existing SMB mount before changing it. Use a root-owned credentials file, never a password in a command or repository. Do not recursively chmod/chown the full archive.
3. **Ubuntu:** install the reviewed scripts under `/opt/municipal-archive/`. Create distinct `archive-reader` and `archive-writer` service accounts sharing a read group for these PDFs. Existing type/year directories need group traversal; new directories are 0750 and PDFs 0640. Use a shared/setgid archive group or an SMB mount with appropriate `uid`, `gid`, `file_mode`, and `dir_mode`. Confirm the writer can write only the two intended trees before starting it.
4. **Ubuntu:** create `/var/lib/municipal-archive-upload`, owned by the writer, mode 0700, outside `/mnt/archive`. Generate a token using `secrets.token_urlsafe(32)` into a root-owned environment file, mode 0600, as `ARCHIVE_UPLOAD_TOKEN=...`. Keep private state/backups out of all HTTP roots. Supply the token through the service environment; never print it in application logs or put it in a URL.
5. **Ubuntu:** install two systemd services. Stop only the earlier manual reader with Ctrl+C before starting its replacement on port 8765. Use the updated reader from this upload release: the older filename-only reader lacks pending-upload protection. Recommended hardening for both: `NoNewPrivileges=true`, `ProtectSystem=strict`, `ProtectHome=true`, `PrivateTmp=true`. Reader uses `User=archive-reader`, `Group=municipal-archive`, and `ReadOnlyPaths=/mnt/archive`. Writer uses `User=archive-writer`, the same read group, `EnvironmentFile=/etc/municipal-archive-upload.env`, and `ReadWritePaths=/mnt/archive/Resolution /mnt/archive/Ordinance /var/lib/municipal-archive-upload`. These existing directories and mount permissions must be checked first. Do not run the writer as root.

Reader command, initially checking the working Preview gate:

```bash
/usr/bin/python3 /opt/municipal-archive/serve-published-archive.py \
  --root /mnt/archive \
  --publication-url 'https://legislativedept6039-git-preview-69c0cb-legislativedept6039-2219.vercel.app/api/archive/published'
```

Writer command (token supplied by its environment file):

```bash
/usr/bin/python3 /opt/municipal-archive/serve-archive-upload.py \
  --root /mnt/archive \
  --state-root /var/lib/municipal-archive-upload
```

6. **Ubuntu:** use separate Cloudflare HTTPS tunnels for ports 8765 and 8766. The reader must allow anonymous PDF access. The writer requires its Bearer token even though the tunnel itself allows connections. Do not tunnel a general file server or DSM. Keep the existing email-protected archive/admin tunnel separate. Quick Tunnel hostnames change when restarted: both configured origins must track the actual running tunnels. Services and tunnels must stay running when the PC reboots.
7. **Vercel Preview:** edit existing variables rather than adding duplicates: `ARCHIVE_BASE_URL` = reader HTTPS origin; `ARCHIVE_UPLOAD_URL` = distinct writer HTTPS origin; `ARCHIVE_UPLOAD_TOKEN` = the writer's token. No filenames, query strings or credentials in origins. These are server-only variables. Keep all existing Supabase variables unchanged. Redeploy the Preview branch. The legacy `ARCHIVE_TEST_PDF_URL`, if retained, must be a full PDF URL, never the tunnel root.
8. **Preview CMS:** link the existing real 221 and 232 PDFs using the picker section's existence check. Confirm canonical paths save, legacy attachment links remain, and both full PDF URLs return `206 application/pdf` with `%PDF-` for a range request. Test both detail pages on desktop and mobile in fresh anonymous browser contexts. Verify root, directories and unattached files return 404, unauthenticated writer requests return 401, and an upload failure leaves the previous attachment intact. Use local fixtures for replacement/unpublication tests rather than changing real published PDFs merely for testing.
9. **Production:** only after Preview and actual PC checks succeed, set the same three variables for Production and deploy the reviewed change to the existing project. Point the reader's publication URL to `https://legislativedept6039.vercel.app/api/archive/published`, restart just that service, then repeat the 221/232 anonymous checks on the production domain. Keep permissions unchanged. Do not claim production success based on local fixtures or a build alone.

## Pending transaction recovery

Keep the transaction UUID from the CMS message and the private state directory. Inspect `/v1/uploads/<UUID>` using an authenticated server-side request. Confirm the actual database record/path and whether its save succeeded before deciding: finalize an already saved attachment; roll back an unsaved attachment. Both actions are idempotent, preserve other transactions' markers and reject unexpectedly changed files. Never delete a pending marker, state file or backup to bypass recovery. Finalization retains the previous backup privately for operator review. If state/backup inspection needs privileged access, use the archive operator account, not a public URL.

## Verification status

On December 4, anonymous live queries found a publication-filter defect: JSON quotes around the path in a scalar PostgREST `eq` filter returned no row, whereas the same validated path without added quotes returned the published Resolution 221 record. The lookup now uses the same literal equality encoding as the installed Supabase SDK. The browser fixture's quote-normalizing workaround was removed so it cannot conceal this mistake. See [the read-only live comparison](../outputs/archive-upload-20261203/publication-filter-live-diagnostic.json). Ubuntu's reader and the public PDF still require an end-to-end recheck after deployment.

Local checks on December 3–4, 2026: production build, TypeScript and ESLint passed; 25 relevant data/protocol/RLS tests and 55 Python archive-service tests passed. Desktop/mobile coverage includes 18 new workflow cases and 8 existing archive cases. One desktop ordinance test was interrupted by overnight machine suspension/stale fixture state; its fresh-server desktop/mobile retry passed. These are isolated transport fixtures and sample PDFs. Details and screenshots are in [local-browser-verification.json](../outputs/archive-upload-20261203/local-browser-verification.json).

This implementation does not itself grant Ubuntu/Synology access or set Vercel variables. Record exact local tests and hosted results in the handoff. Migration 040 was previously applied by the operator. No additional migration, hosted content backfill, production configuration update or production deployment is performed by these instructions.
