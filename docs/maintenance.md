# Release maintenance and publishing

## Automatic release discovery

The Pages workflow runs on a main-branch push, manual dispatch and every six hours.
After the tests pass it parses the official root, MATCH revisions and their
`latest/` and `old/` directories. It selects versions numerically within each known branch,
validates the full package, reads `info.txt` when present, and publishes only
metadata. Downloaded bytes remain in process memory and are discarded after
validation; no firmware is included in the repository or deployment.

The manifest records source URL, file date, hash, byte count, package family,
version/build, notes/history and successful-check time. Unknown hardware branches
are recorded for maintainer attention; they are not automatically enabled. Files
with changed bytes but unchanged version, downgraded `latest/`, missing branches,
bad CRC, unexpected family or invalid headers fail the job. Archive entries get
the same package checks and same-version fingerprint guard. Only lower versions
are recorded as archives. The browser enables their selection for an identified
instrument with a current or older official release in a hardware family already
enabled for flashing.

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
docs, tests, local browser profiles and firmware never enter the site artifact.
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

## On-demand firmware relay

The frontend stays on GitHub Pages. Its firmware POST requests go to
`https://matchday-firmware-relay.ur8us.chatgpt.site/firmware/<sha256>`.
The relay is a separate Cloudflare Worker hosted through Sites. Its source is
`relay/worker.js`; `npm run build:relay` bundles it with the shared manifest
validator into `dist/relay/worker.js`. The Pages publishing job never includes
that bundle or firmware. Frontend and relay deployments are separate; changes to
the Worker must also be deployed to its backend host.

For each POST, the relay retrieves the current trusted Pages manifest, checks its
48-hour freshness limit, and resolves the requested hash to one exact official
URL for a hardware family enabled for flashing. Clients cannot supply a URL or
device identity. It refuses redirects, unknown hashes and unsupported revisions.
GET requests cannot retrieve firmware; CORS allows the updater origin only.
Origin checking is a browser boundary, not authentication: other HTTP clients
can imitate it. This endpoint is deliberately public for the public updater.

The upstream response is streamed through request-local memory with a strict
expected-size limit and a 60-second timeout covering metadata and firmware.
Cancellation aborts the upstream request and releases the reader. There is no
firmware prefetch in the relay, filesystem write, object store, database, Cache
API use or retained global firmware buffer. Response headers include
`Cache-Control: no-store`, `CDN-Cache-Control: no-store` and
`Cloudflare-CDN-Cache-Control: no-store`; upstream fetches also use `no-store`.
No saved relay file exists to delete after an installation. Transient network
buffers are released as requests complete, abort or time out; this is not a
claim of forensic memory erasure by the hosting provider.

The relay permits eight concurrent transfers per Worker isolate and returns 503
when busy. This is a resource bound, not a global rate limit. Platform limits and
hosting availability still apply. The updater can retry a failed request without
reconnecting or opening a local file. It validates the complete package before
rebooting and does not retry uncertain firmware write blocks.

The browser requests firmware only after the deliberate Update/Install action
and required acknowledgments. Browsing releases, connecting, and cancelling a
review issue no firmware request. A physical disconnect aborts preparation. No
manual-download link or file picker is part of the flashing flow.

The scheduled release checker remains responsible for official discovery and
fingerprints: it validates upstream packages in memory and publishes metadata
only. The relay does not change those provenance checks. An interrupted or
unsuccessful release refresh never advances the successful-check timestamp.

The earlier optional Pages mirror has been removed. There is no cache activation
variable or firmware publication step. RigExpert's CORS configuration is no longer
required by this relay-based flow; the [CORS setup guide](cors-setup.md) remains
useful if direct vendor delivery is desired in the future.

References: [Worker streaming](https://developers.cloudflare.com/workers/runtime-apis/streams/),
[fetch cache controls](https://developers.cloudflare.com/workers/examples/cache-using-fetch/).
