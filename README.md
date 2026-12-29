# MATCHDAY ↗

A fresh firmware day for your RigExpert MATCH. An independent, open-source
browser updater with official release discovery and a little personality.

**[Open MATCHDAY](https://ur8us.github.io/rigexpert-matchday/)** ·
[Browser & OS support](docs/compatibility.md) · [Test results](docs/testing.md) ·
[Research and decisions](docs/research.md)

## Supported instruments

| Instrument | Version checking | Browser flashing |
| --- | --- | --- |
| MATCH revision 1 | Yes | Yes; physical update from 1.11.0a to 1.15.2a verified |
| MATCH revision 3 | Yes | Disabled pending bootloader and hardware validation |
| MATCH U and other RigExpert products | Rejected | Not supported |

Revision 1 and revision 3 use different firmware families. The highest version
number is **not** necessarily compatible with your MATCH. Unknown identities
never default to revision 1.

## Use it

1. Open the HTTPS site in desktop Chrome or Edge. Close AntScope and FlashTool;
   connect only your MATCH with a USB data cable and switch it on.
2. Choose **Connect / Check my device** and grant access. Nothing is flashed at
   this stage. Previously authorized devices can be checked automatically.
3. Review the installed and proposed versions and intervening release notes.
   Updates crossing **1.11 require repeating previous user calibrations**.
4. Review the release and any calibration or downgrade acknowledgment. Nothing
   is downloaded merely by connecting or browsing versions.
5. Choose **Update my MATCH**. The official image is streamed through an on-demand
   relay into this tab, checked in full, then flashed. No file to save or select.
   If loading fails, try the update again; the instrument has not been restarted.
   Reconnection is automatic when already permitted.
   If the browser asks again after the reboot,
   allow the **AA-Boot** device belonging to this instrument. Keep power stable,
   the computer awake and the tab open.
6. Success is shown only after the bootloader checks the image and the running
   instrument independently confirms its identity, new version and license.

**Install an earlier version** lists verified releases older than the installed
firmware, including when a newer update is available. This section stays below
the latest update and is collapsed until clicked. After a successful installation, upgrade and downgrade
choices are refreshed immediately without reconnecting. Select a version, review
changes that may be lost, and accept the separate downgrade confirmation. Nothing downgrades
automatically. Rollback has automated coverage but has not been physically
validated; older releases may affect features, settings or calibration.

Version labels show the release and build consistently, for example **1.12
(build 0)**. The raw analyzer reply remains available in the version help. A
trailing `a` is observed in those replies; its precise vendor meaning is not
established here and is not treated as an updater error.

Without a cable, expand **Check a version without USB** for the manual comparison
and release table. This section hides while an identified instrument is connected
and returns after disconnect. The MATCH startup
screen displays its firmware version. Ask RigExpert if its hardware revision is
unknown; do not infer it from the installed version alone.

## Official firmware, automatically discovered

Every six hours, GitHub Actions parses the [official firmware tree](https://rigexpert.com/files/firmware/),
selects the newest package **within each known MATCH revision**, parses available
`info.txt` notes, and validates the package before updating `data/releases.json`.
The page fetches this manifest afresh on each visit. Failed refreshes leave the
last successful check time unchanged; metadata older than 48 hours cannot enable
flashing. GitHub schedules can be delayed or disabled after repository inactivity.

Only metadata and file fingerprints are published on GitHub Pages. Firmware
binaries are never committed or included in a site deployment.

When a user starts an installation, a short-lived backend relay fetches the exact
verified official release and streams it to the browser. The relay has no file,
bucket, database or firmware cache storage. It uses no-store responses, aborts
unfinished upstream requests and limits each request to 60 seconds. The browser
checks hardware family, size, header, CRC-32 and SHA-256 before any reboot.
Explicit downgrades use the same path with their own consent. See
[relay operation](docs/maintenance.md#on-demand-firmware-relay).

Published file timestamps are labeled as such, rather than invented release dates.

New revisions are recorded for review but never enabled automatically. A file
that changes without a version change, a downgrade in `latest/`, a missing branch,
or a corrupt package makes the refresh fail for maintainer review. See
[release maintenance](docs/maintenance.md).

## Recovery and limitations

The first firmware block starts an erase. An interruption can leave the
instrument in its bootloader. The page never retries an uncertain block because
the protocol has no sequence number or resume token. Keep power stable, close the
tab and use the [official MATCH FlashTool](https://rigexpert.com/antenna-analyzers/upgaradeable-antenna-analyzer-match/)
or RigExpert support if it does not return to normal operation. Never use a MATCH U
or other revision's package to recover it.

This project does not send calibration, settings, serial-programming or license
modification commands. It checks that the feature license remains unchanged;
full settings/calibration preservation has not been exhaustively validated.
Read [protocol boundaries](docs/protocol.md) and [hardware test scope](docs/testing.md).

## Develop

Requires Node.js 22+, npm and Python 3. The frontend is plain JavaScript on
GitHub Pages; firmware delivery uses a separate streaming Worker.

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
npm start
npm test
python3 -m unittest discover -s tests -p 'test_*.py' -v
npm run build
```

Open `http://localhost:4173`. `dist/` contains only the static website.
`npm run releases:check` checks the current upstream metadata without writing;
`npm run releases:refresh` refreshes it. Both download official firmware into
memory for validation and discard it after hashing.

The modules separate device definitions and version rules (`domain.js`), package
validation (`firmware.js`), bounded relay downloads (`download.js`), WebHID (`hid.js`), the update state machine
(`updater.js`), and the interface (`app.js`). Adding a model requires its own
verified identity, package family, transport/protocol, recovery evidence and tests.
Do not extend a VID/PID filter alone: these USB IDs are shared across products.

## License and independence

Original project code and visual assets: **MIT**. No AntScope2 code,
manufacturer logos, screenshots, proprietary firmware or diagnostic captures are
included. AntScope2 is GPL-3.0-or-later; its public behavior was researched and the
client was independently implemented. Vendor release-note text in the manifest
remains attributed to RigExpert. See [NOTICE](NOTICE.md).

MATCHDAY is a community project and is not affiliated with or endorsed by
RigExpert. RigExpert and MATCH belong to their respective trademark owner.
