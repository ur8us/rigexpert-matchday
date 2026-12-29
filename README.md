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
4. The page prepares the correct official firmware in memory. When cached delivery
   is enabled, nothing needs to be saved or selected. Otherwise it tries RigExpert
   directly. A failed download reveals the official link and local file picker.
   Both paths check the package, hardware family, size, CRC-32 and SHA-256.
5. Choose **Update my MATCH**. Reconnection is automatic when already permitted.
   If the browser asks again after the reboot,
   allow the **AA-Boot** device belonging to this instrument. Keep power stable,
   the computer awake and the tab open.
6. Success is shown only after the bootloader checks the image and the running
   instrument independently confirms its identity, new version and license.

When the analyzer is current, **Install an earlier version** lists verified
archived releases for its revision. Select a version, review changes that may be
lost, and accept the separate downgrade confirmation. Nothing downgrades
automatically. Rollback has automated coverage but has not been physically
validated; older releases may affect features, settings or calibration.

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

By default, only metadata and file fingerprints are published. A server-side
cache can be populated by GitHub Actions and served alongside the page, once
firmware-distribution permission is confirmed. It includes validated revision 1
updates and archives, named by their complete-file SHA-256. Firmware stays out of
Git; the deployed manifest retains the official source URLs. The browser reads
the selected cached package directly into memory and validates it again before
flashing. No separate application server is needed. See [cache setup](docs/maintenance.md#cached-firmware-delivery).

Public cached delivery is disabled until authorized. RigExpert's server did not
supply CORS permission when tested, so the default direct-download path currently
falls back to the official link and local file selection.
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

Requires Node.js 22+, npm and Python 3. No runtime framework, CDN or server-side
application is needed.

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
validation (`firmware.js`), bounded official downloads (`download.js`), WebHID (`hid.js`), the update state machine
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
