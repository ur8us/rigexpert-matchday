# Release maintenance and publishing

## Automatic release discovery

The Pages workflow runs on a main-branch push, manual dispatch and every six hours.
After the tests pass it parses the official root, MATCH revisions and their
`latest/` and `old/` directories. It selects versions numerically within each known branch,
validates the full package, reads `info.txt` when present, and publishes only
metadata by default. Downloaded bytes remain in process memory unless the
separate authorized cache step is enabled.

The manifest records source URL, file date, hash, byte count, package family,
version/build, notes/history and successful-check time. Unknown hardware branches
are recorded for maintainer attention; they are not automatically enabled. Files
with changed bytes but unchanged version, downgraded `latest/`, missing branches,
bad CRC, unexpected family or invalid headers fail the job. Archive entries get
the same package checks and same-version fingerprint guard. Only lower versions
are recorded as archives. The browser enables their selection only for a current,
identified instrument in a hardware family already enabled for flashing.

When a refresh fails, the deployed site keeps its last successful metadata. After
48 hours the client disables updating and describes the information as stale.
Check failed workflow runs and the page's check time. GitHub may delay schedules
or disable scheduled workflows on inactive public repositories; enable the
workflow and dispatch it after investigating. Do not advance `checkedAt` manually
to hide a failure.

`npm run releases:check` performs a read-only upstream check. `npm run
releases:refresh` replaces metadata after validation. If a vendor deliberately
replaces same-version bytes, investigate provenance and release notes before
reviewing a manifest change. Do not silently relax the changed-file guard.

## Deployment

The workflow tests the exact source commit before publishing. The publishing job
checks out that same commit, refreshes metadata, commits only that JSON file, and
pushes without force. A conflicting newer main branch makes the push fail rather
than publishing untested source. The scheduled job deploys its own artifact:
bot commits do not depend on recursively triggering another workflow.

The static build recreates `dist/` and copies only `index.html`, `styles.css`,
`favicon.svg`, production modules, `data/releases.json`, and `.nojekyll`. Source
docs, tests and local browser profiles never enter the site artifact. Firmware
only enters it through the separately enabled cache step below.
There is no service worker, analytics SDK, third-party script or runtime CDN.

Actions are pinned by commit. Pull requests run only verification with read-only
repository permission. Publishing gets the contents/Pages/OIDC permissions it
needs. No custom API key or firmware proxy credential is required.

## Public release review

Before each push, inspect all tracked files, the staged diff and commit history.
Check source, tests, assets, workflow output and the built artifact for secrets,
private filesystem paths, personal data, individual device identifiers, diagnostic
captures and firmware binaries. Synthetic tests should generate identifiers, not
copy a device log. Keep legitimate third-party attribution and license notices.

After publishing, check the successful Actions run, repository visibility, HTTPS
page, live manifest timestamp and browser behavior. Document exact test results
and actual hardware scope in `docs/testing.md`. Do not broaden hardware support
merely because a browser mock or directory parser passed.

## Adding a device

Keep identity, package validation, transport and update state machine boundaries
separate. Establish the exact model and hardware revision, read-only identity
protocol, safe boot transition, package provenance, acknowledgment behavior and
recovery limits. Add an adapter and independent tests. Use only material licensed
for incorporation; researching another project's protocol does not authorize
copying its code into this MIT project.

## Direct firmware downloads

The browser requests the selected official URL with CORS, without cookies or a
referrer, and refuses redirects. The response is streamed into a bounded buffer
and checked against the manifest before any reboot. Downloads time out after
60 seconds and are discarded on disconnect or a changed selection. Failures
reveal the official-download/local-file fallback; they never start a flash.

RigExpert's server did not include `Access-Control-Allow-Origin` in the tested
firmware responses. Automatic fetching requires the vendor to permit the origin
`https://ur8us.github.io` on the firmware responses, including archived releases.
The origin has no project path. Alternatively, serving this app on the firmware
origin would avoid the cross-origin restriction. A mirror requires confirmed firmware-distribution permission. The optional
cache below uses the existing Pages deployment rather than a separate host. `no-cors` cannot provide readable firmware bytes. See
[MDN's fetch/CORS documentation](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch#making_cross-origin_requests).

For administrator-ready Cloudflare, Apache and Nginx instructions, see
[CORS setup](cors-setup.md).

## Cached firmware delivery

The server-side job can prepare a cache as part of the existing six-hourly Pages
build. This is a scheduled cache, not an on-demand proxy: visitors cannot supply
URLs, and no server handles USB traffic. A new upstream release becomes available
after the next successful discovery, validation and deployment.

After obtaining permission to distribute the vendor firmware, set the repository
Actions variable `FIRMWARE_CACHE_AUTHORIZED` to `true` and dispatch the Pages
workflow. This variable is unset by default. Configuration is described in
[GitHub's variables documentation](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables).

After the static build, `python3 scripts/cache_firmware.py dist` fetches the exact
revision 1 latest and archive URLs from the fresh manifest. It verifies the model,
revision, version/build, length, CRC and full-file SHA-256 again. Source redirects
are restricted to RigExpert's firmware directory. A missing, changed or invalid
package fails the job before upload; the previous deployment remains intact.

Verified packages are written as `dist/firmware/<sha256>.bin`. Only after all
packages pass does the script mark the **deployed** manifest with
`firmwareCache: true`. The manifest committed to Git remains metadata only.
The browser then requests a same-origin path derived from that hash, with no
credentials or redirects. Bytes go directly to the existing validator and update
session in memory. No download dialog, file picker or local save is needed on the
successful path. Explicit downgrade selection uses the same cache and retains
its separate consent. An invalid cache response cannot enable flashing.

The normal build always clears `dist/`, so old files cannot silently accumulate.
To stop serving firmware, remove the variable (or set it to `false`) and dispatch
a successful deployment. This replaces the artifact with the metadata-only site;
previously downloaded copies or external CDN caches cannot be recalled. Do not
commit firmware binaries or include them in test fixtures. Public distribution
permission is a prerequisite, independent of this project's MIT code license.
