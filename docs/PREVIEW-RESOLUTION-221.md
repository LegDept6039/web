# Public PDF test for Resolution No. 221-2026

For the newer shared-address, published-only `Resolution/YEAR/FILENAME.pdf` extension, follow [Published PDF archive: Preview rollout](PUBLISHED-PDF-ARCHIVE.md). The single-file procedure below describes the earlier working test.

This procedure publishes **only the approved `RN2212026.pdf` copy** for a temporary Preview test. The Next.js override applies only to a published resolution numbered `221-2026`, approved `2026-10-19`, when `VERCEL_ENV=preview` and `ARCHIVE_TEST_PDF_URL` is a valid HTTPS PDF URL. Other records and normal attachment links retain their existing behavior. A missing or invalid variable keeps the normal attachment behavior. No Supabase edits or SQL migrations are required.

The test branch is `preview/resolution-221-pdf-20261203`. Keep it separate from the project's production branch. Do not merge it, promote a deployment, change production variables, or run `vercel --prod` for this test.

## What is already verified, and what remains

On December 3, 2026, an anonymous request to the supplied `liverpool-regime-gbp-nasa.trycloudflare.com/RN2212026.pdf` URL redirected through Cloudflare login and displayed an email field. It was **not** an anonymous PDF response. A page change cannot remove the authentication imposed by that origin.

The replacement full URL is `https://deposit-roles-salon-ham.trycloudflare.com/RN2212026.pdf`. On December 3, anonymous HTTP checks returned `206 application/pdf` with a valid PDF header, and fresh desktop/mobile Chrome contexts received the full PDF (`200 application/pdf`, 1,047,249 bytes) without cookies, sign-in, email inputs, or a redirect. The new origin's `/`, `/draft.pdf`, and `/admin` paths returned `404`. Use this full URL as the branch-specific Preview value while that temporary tunnel remains running.

Create a separate tunnel to the restricted server below. Leave the existing archive and Synology admin tunnels and their email protection unchanged. The instructions below do not expose `/mnt/archive` itself or alter its mount permissions.

The real PDF also rendered in the local production-build Preview viewer on desktop and mobile Chrome emulation. The new-tab link worked, and unrelated Resolution 232-2026 retained its ordinary attachment. Local resolution metadata was an isolated Supabase fixture; this does not verify the hosted database. The actual PDF's first page visibly confirms Resolution No. 221, Series of 2026, and the October 19, 2026 session. Evidence is in `outputs/resolution-221-preview-20261203/real-tunnel-browser-summary.json`.

The [Vercel deployment for commit 7e1b94e](https://vercel.com/legislativedept6039-2219/legislativedept6039/8LHKovQHiwk5xNbNmkuZShPo1rBK) failed because its build lacked one or both required Supabase values, as confirmed by the user-supplied error: `Supabase mode requires SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY`. The user added the Preview values and confirmed the replacement `ARCHIVE_TEST_PDF_URL` was saved in Preview. The fresh build for commit **5649645** then succeeded at **1:52 PM Manila time on December 3, 2026**. Keep `CONTENT_SOURCE=supabase`; no mock fallback was introduced. GitHub push access is available; authenticated Vercel settings access remains unavailable in this workspace.

The user then added a Deployment Protection Exception for only the test Preview hostname. The deployment for commit **6481c60** also succeeded. The hosted [Resolution No. 221-2026 Preview page](https://legislativedept6039-git-preview-69c0cb-legislativedept6039-2219.vercel.app/legislative/resolutions/fb491691-4cc8-4dcb-a108-fa931720a8f3) now opens anonymously and embeds the correct replacement PDF URL. Its [verified deployment overview](https://vercel.com/legislativedept6039-2219/legislativedept6039/465NnKkNcpHfW6fkv1Vo2sLQJ7zn) identifies the successful build.

Fresh desktop Chrome and mobile Chrome emulation passed against the **real hosted Supabase records and real PDF**, with no fixtures, external-request interception, cookies, authentication headers, login, email, or code. The two-page PDF rendered in the viewer and opened from the new-tab link. Resolution 221's approval date was October 19, 2026. Unrelated Resolution 232 remained readable with its ordinary no-attachment state and no test viewer. Both profiles had no page errors or horizontal overflow. The archive's selected 17th-term/search state remained in the detail page's return link. Evidence and screenshots are in `outputs/resolution-221-preview-20261203/hosted-preview-real-records.json` and the neighboring `hosted-preview-*.png` files. Production, Supabase records, and CMS permissions were not modified.

## 1. Windows PowerShell: copy the one-file server into Ubuntu

Use **Windows PowerShell**, in the existing project checkout:

```powershell
Set-Location C:\Users\OJT\Desktop\web
git branch --show-current
```

The branch should be `preview/resolution-221-pdf-20261203`. The local file to transfer is `scripts\archive\serve-resolution-221.py`. If you use a different checkout, get the committed preview branch there first; keep the current checkout and unrelated changes intact. To obtain the already pushed branch in a fresh directory:

```powershell
git clone --branch preview/resolution-221-pdf-20261203 --single-branch https://github.com/LegDept6039/web.git web-archive-preview
```

If SSH already works between Windows and Ubuntu, replace the host and port below with that existing connection. For example, a VirtualBox NAT SSH forward might use `127.0.0.1` and port `2222`; a bridged VM uses its Ubuntu IP and usually port `22`. These are examples, not detected settings.

```powershell
$ArchiveVm = 'your-ubuntu-user@127.0.0.1'
$ArchiveSshPort = 2222
scp.exe -P $ArchiveSshPort .\scripts\archive\serve-resolution-221.py "${ArchiveVm}:serve-resolution-221.py"
```

If SSH is not configured, copy **just that Python script** into the Ubuntu user's home directory through your existing VirtualBox shared folder or file-transfer method. No Windows port forwarding for HTTP/PDF access is needed: `cloudflared` runs inside Ubuntu and connects outbound.

## 2. Ubuntu terminal: choose and copy the approved PDF

Run these commands **inside Ubuntu**, not PowerShell:

```bash
python3 --version
cloudflared --version
find /mnt/archive -type f -name 'RN2212026.pdf' -print
```

If Python is missing, install Ubuntu's package with `sudo apt update` followed by `sudo apt install python3`. If `cloudflared` is missing, follow [Cloudflare's official downloads instructions](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/). The existing working tunnel may already provide it.

Select the exact approved file from the `find` output. If multiple copies exist, confirm the published resolution's number and October 19, 2026 approval date before copying. Replace the source placeholder below with that full file path:

```bash
umask 077
install -d -m 700 "$HOME/resolution-221-preview/files" "$HOME/resolution-221-preview/tools"
install -m 600 -- '/mnt/archive/REPLACE-WITH-EXACT-PATH/RN2212026.pdf' "$HOME/resolution-221-preview/files/RN2212026.pdf"
install -m 600 -- "$HOME/serve-resolution-221.py" "$HOME/resolution-221-preview/tools/serve-resolution-221.py"
```

Only one PDF belongs in `files`. Do not copy drafts, credentials, other resolutions, or any Synology configuration. Run the server as your normal Ubuntu user; do not use `sudo` to launch it.

## 3. Ubuntu terminal A: start the restricted origin

```bash
python3 "$HOME/resolution-221-preview/tools/serve-resolution-221.py" --file "$HOME/resolution-221-preview/files/RN2212026.pdf"
```

Leave terminal A open. This server binds to **`127.0.0.1:8765` only** and permits GET/HEAD for exactly `/RN2212026.pdf` (a query string is allowed). It returns PDF/inline headers, supports byte ranges for browser viewers, and streams bounded chunks. Other paths return 404; it has no directory browser or upload/edit endpoint. The script also checks the selected filename and PDF header before starting.

In a second **Ubuntu terminal**, verify the origin before exposing it:

```bash
curl -I http://127.0.0.1:8765/RN2212026.pdf
curl -sS --range 0-4 http://127.0.0.1:8765/RN2212026.pdf
curl -I http://127.0.0.1:8765/
curl --path-as-is -I http://127.0.0.1:8765/../draft.pdf
curl -I http://127.0.0.1:8765/admin
```

Expect `200` and `Content-Type: application/pdf` for the PDF HEAD, `%PDF-` from the range request, and `404` for the last three requests.

## 4. Ubuntu terminal B: create a new public test tunnel

Use a new **Ubuntu terminal** and leave the existing protected tunnels running:

```bash
cloudflared tunnel --url http://127.0.0.1:8765
```

Do **not** add `--allowed-mail` to this new test command. Cloudflare documents that this flag requires email/PIN authentication; a Quick Tunnel created without it is accessible by URL. Copy the new HTTPS `trycloudflare.com` address printed in terminal B and append `/RN2212026.pdf`. [Cloudflare Quick Tunnels documentation](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

For example, if the new hostname is `example-test.trycloudflare.com`, the **full** value is:

```text
https://example-test.trycloudflare.com/RN2212026.pdf
```

Use the address from your terminal, not this example or a previous tunnel's hostname. The URL changes when the Quick Tunnel restarts. Keep both Ubuntu terminals and the VM running during the test; the tunnel stops when its process stops. Quick Tunnels are temporary testing tools with no uptime guarantee. [Cloudflare Quick Tunnels documentation](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

If this command reports a conflict with an existing `cloudflared` configuration, do not edit or rename a configuration used by a running archive/admin tunnel. Run the test from a separate Ubuntu account with no tunnel configuration, or resolve the test command's configuration separately before proceeding. If the new URL still prompts for email, stop the new test process and verify its command and port; do not remove protection from the existing archive service.

## 5. Windows PowerShell and Edge: verify anonymous PDF access

In **Windows PowerShell**, use your newly generated full URL:

```powershell
$ArchiveTestPdfUrl = 'https://REPLACE-WITH-NEW-HOST.trycloudflare.com/RN2212026.pdf'
curl.exe --silent --show-error --max-time 30 --head $ArchiveTestPdfUrl
curl.exe --silent --show-error --max-time 30 --range 0-4 --dump-header - $ArchiveTestPdfUrl
Start-Process msedge.exe -ArgumentList @('-inprivate', $ArchiveTestPdfUrl)
```

The HEAD should return `200` with `Content-Type: application/pdf`; the range response should return `206`, a `Content-Range` header, and `%PDF-`. A redirect to `login.trycloudflare.com`, an email field, or `text/html` is a failed check. `curl.exe` sends no browser login cookies here. In the **new Edge InPrivate window**, confirm the PDF itself opens without entering an email or code. Repeat on a phone in a fresh private tab, preferably on mobile data.

Confirm the public root is unavailable too:

```powershell
$ArchiveTestOrigin = ([uri]$ArchiveTestPdfUrl).GetLeftPart([System.UriPartial]::Authority)
curl.exe --silent --show-error --head "$ArchiveTestOrigin/"
curl.exe --silent --show-error --head "$ArchiveTestOrigin/draft.pdf"
curl.exe --silent --show-error --head "$ArchiveTestOrigin/admin"
```

All three must return `404`. The only public file is the approved test PDF; anyone with its URL can read or save it.

## 6. Vercel dashboard: update Preview only, then redeploy the branch

1. Open the **existing Vercel project connected to `LegDept6039/web`**. Confirm its Production Branch in Settings → Git, and confirm the preview branch differs from it.
2. Open Settings → Environment Variables. Locate `ARCHIVE_TEST_PDF_URL` and edit its **Preview** value. Prefer a branch-specific Preview override for `preview/resolution-221-pdf-20261203` so other previews retain their settings.
3. Paste the complete new HTTPS URL ending in `/RN2212026.pdf`. Do not use a Synology admin URL, a folder URL, HTML login page, or `NEXT_PUBLIC_` variable. Leave Production and Development selections/values unchanged. If the existing variable applies to multiple environments, create a Preview/branch-specific value instead of modifying their shared value.
4. Save. The tested branch is already on GitHub. Inspect the failed deployment's build logs and resolve the reported error, then use this branch's Preview deployment **Redeploy** action. Confirm the selected deployment is **Preview**. Never choose Promote to Production.
5. Open the new Preview deployment URL from its deployment details. An environment-variable edit affects new deployments, not an already built deployment. Branch-specific values override the common Preview value. [Vercel environment-variable documentation](https://vercel.com/docs/environment-variables).

For anonymous access to this Preview, an authorized project administrator can add a **Deployment Protection Exception for this one domain**:

1. In the existing Vercel project, open **Deployment Protection** (under Security or the project settings/sidebar).
2. In **Deployment Protection Exceptions**, select **Add Domain**.
3. Enter `legislativedept6039-git-preview-69c0cb-legislativedept6039-2219.vercel.app` and select **Continue**.
4. Enter that same domain again and the confirmation text `unprotect my domain`, then select **Confirm**.
5. Open the Preview in a new private window. It should reach the municipal page without a Vercel login. This exception applies to existing and future deployments at that Preview hostname. The app's staff login and CMS permissions still apply inside the site.

Vercel's current documentation makes domain exceptions available on all plans. Keep the production domain and unrelated Preview domains out of the exception list; no project-wide protection toggle is needed. Until the exception is saved and checked, the hosted page cannot be called publicly verified. [Vercel Deployment Protection Exceptions](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/deployment-protection-exceptions).

## 7. Preview page: desktop/mobile and isolation checks

On the new Preview URL, open Legislative → Resolutions and select the published Resolution No. **221-2026**, approved **October 19, 2026**. Test in a signed-out/private desktop browser and a mobile browser:

- Resolution details are readable without the municipal staff login.
- The existing PDF viewer appears below the resolution details and displays `RN2212026.pdf`.
- The visible **Open PDF in new tab** link opens the same PDF without email verification. Mobile browsers that do not render embedded PDFs can use this link.
- Open one unrelated published resolution and verify its attachment behavior is unchanged.
- Remove/blank the branch-specific Preview test variable and redeploy Preview to confirm the target returns to its usual attachment behavior; restore the valid test value and redeploy to continue the test.
- The code ignores the override outside `VERCEL_ENV=preview`, even if the variable is accidentally set there. Use the local production-isolation test result for this check; do not redeploy production to test it.

If the direct PDF works but the embedded view stays blank, try the new-tab link on that browser and inspect whether the tunnel response has an unexpected frame-blocking header. Do not bypass browser certificate warnings or authentication. An unavailable tunnel needs its server/VM restored or a fresh full URL and a new Preview deployment.

## 8. Stop the temporary test

In **Ubuntu terminal B**, press `Ctrl+C` to stop only the new PDF Quick Tunnel. In **terminal A**, press `Ctrl+C` to stop only the restricted PDF server. Leave the original protected services running. Remove/blank the branch-specific `ARCHIVE_TEST_PDF_URL` and redeploy Preview if you want to remove its test viewer. Do not promote or merge this test into production.

To restore Vercel protection for this test Preview afterward, remove only its domain from **Deployment Protection Exceptions**. Confirm that domain and the text `reprotect my domain` when prompted. This changes the Preview exception, not production or the site's staff permissions.

## Local server verification

The Python tests use a generated PDF-like fixture and neighboring private files in a temporary directory. They do not access Synology or launch a tunnel. On Ubuntu, from the repository root:

```bash
python3 -m unittest discover -s tests/archive -p 'test_*.py' -v
```
