# Release maintenance and publishing

## Automatic release discovery

The Pages workflow runs on a main-branch push, manual dispatch and every six hours.
After the tests pass it parses the official root, MATCH revisions and their
`latest/` directories. It selects versions numerically within each known branch,
validates the full package, reads `info.txt` when present, and publishes only
metadata. Downloaded bytes remain in process memory, not the repository/artifact.

The manifest records source URL, file date, hash, byte count, package family,
version/build, notes/history and successful-check time. Unknown hardware branches
are recorded for maintainer attention; they are not automatically enabled. Files
with changed bytes but unchanged version, downgraded `latest/`, missing branches,
bad CRC, unexpected family or invalid headers fail the job.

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
