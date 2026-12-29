# Research and implementation decisions

Research checked on 2026-12-29. Release versions are deliberately not baked into
the application: the maintained manifest discovers changes in the official tree.

## Instrument identity and transport

The [MATCH product page](https://rigexpert.com/antenna-analyzers/upgaradeable-antenna-analyzer-match/)
links to FlashTool for Windows/macOS. Its [user manual](https://rigexpert.com/files/product_documentation/Match/MATCH-Upgradeable-Antenna-and-Cable-Analyzer-User-Manual.EN.pdf)
describes the startup firmware display and distinguishes firmware from paid
feature upgrades. The official [firmware root](https://rigexpert.com/files/firmware/)
separates `match/` from `matchu/`, and MATCH contains `rev_1/` and `rev_3/`.

The public [device definitions](https://github.com/rigexpert/AntScope2/blob/cde61142780fb0b4d1dac06e763d554ba213e5c5/analyzer/analyzerparameters.h)
identify MATCH prefixes 1800/1810 and MATCH U prefixes 1801/1811. These are family
prefixes, not individual device identifiers. The [HID implementation](https://github.com/rigexpert/AntScope2/blob/cde61142780fb0b4d1dac06e763d554ba213e5c5/analyzer/hid_analyzer.cpp)
documents the application/bootloader transition and per-block acknowledgments.

| Alternative | Practical tradeoff | Decision |
| --- | --- | --- |
| WebHID | Matches the actual HID interfaces; uses OS HID drivers; limited desktop browser support | Use for MATCH |
| Web Serial | Excellent fit for ESP/UART products, but MATCH's update interface is not a serial port | Do not pretend HID is serial |
| WebUSB / generic DFU | Useful for true DFU devices; may require driver reassignment, and HID is a protected USB class | Do not replace the HID driver |
| Local helper/server | Broader browser coverage, but requires software installation and a local trust boundary | Not needed for the verified MATCH path |

Chrome's [WebHID guide](https://developer.chrome.com/docs/capabilities/hid) establishes
secure-context, user-gesture and permission requirements. A previously authorized
device can reconnect through `getDevices()` and connect/disconnect events.
The application and bootloader have different product IDs, so a first update can
need a second permission. The updater first reuses authorized access. If the
original Update click still supplies transient activation, it opens the browser
chooser directly; otherwise it continues checking for authorized reconnection
and shows a plain-language Continue update action only when needed. It never
synthesizes a gesture or bypasses permission. See [user activation](https://developer.mozilla.org/en-US/docs/Web/API/UserActivation/isActive). [MDN's HIDDevice reference](https://developer.mozilla.org/en-US/docs/Web/API/HIDDevice)
also makes clear that WebHID does not expose a USB serial-number property.

The application therefore reads identity through the device protocol. At the boot
boundary it checks the firmware family and installed version, requires one granted
RigExpert device, and tells the user to physically connect only one instrument.
This is not cryptographic device authentication. The exact original application
identity is checked again after restart. See [protocol](protocol.md).

## Distribution, versions and integrity

Direct browser fetch, a third-party proxy, firmware mirroring, and a metadata-only
sync were compared. The official text/file responses tested with an Origin header
did not include `Access-Control-Allow-Origin`. The server also used a very long
cache lifetime. No public redistribution license was established for firmware.

We chose a same-origin JSON manifest, refreshed from official HTTPS directory
listings every six hours, with `cache: no-store` in the page and no service worker.
The checker verifies package identity, length and CRC, then publishes its SHA-256
and provenance links. It never writes firmware to the repository. Direct browser
fetch failed because the vendor responses lacked CORS permission; `no-cors`
would provide opaque, unreadable responses. [Fetch CORS documentation](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch#making_cross-origin_requests)

Firmware delivery now uses an on-demand streaming relay. Compared with a
scheduled public mirror, it retains no firmware files and performs no relay
prefetch. The public page sends only a verified package hash when installation
starts; the backend resolves the official URL from fresh trusted metadata. The
tradeoff is dependency on upstream availability during each installation and a
separate Worker deployment. Both successful updates and explicit downgrades use
this path. Temporary technical buffering is not a claim that every relay design
qualifies for a particular legal exemption. See [relay operation](maintenance.md#on-demand-firmware-relay).

Version comparisons use numeric components, not decimals or strings: 1.11 follows
1.9. The MATCH `a` suffix is observed on real application replies; its precise vendor meaning has not been established. The
bootloader's build number is checked separately. No metadata or unknown identity
is ever interpreted as “up to date.” Stale metadata disables writes.

Package CRC catches corruption; the [Web Crypto digest API](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest)
checks the complete file against the observed official bytes. A fingerprint is not
a manufacturer signature, and a compromised official server or publishing account
is outside that guarantee. No signatures, licenses or encryption are bypassed.

The [revision 1 notes](https://rigexpert.com/files/firmware/match/rev_1/latest/info.txt)
explicitly require repeating previous user calibrations at 1.11. This is a
pre-update acknowledgment when crossing that version, not a footnote after a
flash. All intervening notes are presented. [Revision 3](https://rigexpert.com/files/firmware/match/rev_3/latest/)
had no `info.txt` at inspection; the site says notes are unavailable. File
last-modified dates are not mislabeled as confirmed release dates.

## Onboarding, feedback and visual design

[ESP Web Tools](https://esphome.github.io/esp-web-tools/) demonstrates automatic
hardware selection from a manifest and checking whether firmware is already
current. We adopt those product ideas, not its ESP-specific flasher.
[Its source](https://github.com/esphome/esp-web-tools) also illustrates separating
installation metadata from the page that hosts the controls.

[Intellijel's updater](https://intellijel.github.io/firmware/) separates connection
and update, provides device-specific boot instructions, and warns about keeping the
tab active. [webdfu](https://github.com/devanlai/webdfu) makes interface/driver
constraints visible. Those are useful patterns, but their DFU protocol and manual
address/file-selection controls would be inappropriate for MATCH.

[Keysight's E4990A update guidance](https://helpfiles.keysight.com/csg/e4990a/product_information/maintenance/updating_firmware.htm)
distinguishes firmware from calibration data and describes the restart explicitly.
We likewise distinguish update completion, device restart and verification, but
do not transfer another instrument's calibration-preservation guarantee to MATCH.

Real user reports informed failure states: [ESP Web Tools issue 353](https://github.com/esphome/esp-web-tools/issues/353)
describes a chooser that opens but cannot access the port; [issue 576](https://github.com/esphome/esp-web-tools/issues/576)
describes a dependency/CDN loading failure. These motivated actionable cable/app/
permission help and a self-contained website with no runtime CDN imports.
[MATCH owner feedback](https://www.eham.net/reviews/view-product/16054) emphasizes
the instrument's continued upgrades and FlashTool workflow. These are individual
reports, not reliability statistics or a representative usability study.

The original visual treatment uses warm paper colors, orange accents, an abstract
instrument drawing, a diagonal perspective name ticker and understated jokes.
Firmware progress remains stationary and readable. A pause control and
`prefers-reduced-motion` follow [W3C motion guidance](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html).
Native buttons/inputs, keyboard focus, a skip link, semantic tables and restrained
live regions follow [status-message guidance](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).
Locale humor is always English: 80+ language tags map through `Intl.DisplayNames`,
with a plain English fallback. This does not claim the instrument's language changed.

## Reliability, testing and deployment

Retrying failed blocks was rejected: the sequential stream exposes no offset or
sequence number. The first WRITE can erase application flash. Each chunk must
receive a fresh acknowledgment; CHECK must receive its own response. The updated
image identity is read before START, then the running firmware is queried again.
An error never produces a success celebration. No destructive hardware fault test
was performed; disconnect/error paths are simulated.

Vanilla ES modules were chosen over a component framework because this is one
static screen with a small explicit state machine. That keeps the delivered
dependency surface small and makes the same protocol code testable in isolation.
Playwright tests the real page with simulated HID reports, including truncated
fields, permission changes and failed verification. Unit tests cover the binary
and version rules; Python tests cover directory discovery. A controlled physical
MATCH was then updated through actual Chromium WebHID. The exact scope and results
are in [testing](testing.md), including test-profile permission limitations.

[GitHub Pages custom workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
provide HTTPS, static artifact deployment, and a shared location for the scheduled
metadata task. A separate application server or proxy would add operations and
firmware-distribution responsibilities. Tests gate deployment; action commits
are pinned; pull requests receive no publishing permissions. The artifact has an
explicit file allowlist. Scheduled refresh failures preserve old data and are
visible in Actions; the site fails closed after 48 hours.

## Licensing boundary

The [current AntScope2 README](https://github.com/rigexpert/AntScope2/blob/master/README.md)
states GPL-3.0-or-later. This repository does not copy, translate, link or bundle
that implementation. The JavaScript protocol adapter and tests were independently
written around observed behavior; the visual assets are original. Vendor firmware
is never stored in the repository or deployment; the on-demand relay streams it
without persistent storage. The MIT grant covers original project code, not vendor
names, release notes, or firmware. Further device support requires the same
provenance and compatibility review.

## Compact interface and explicit rollback

The default view contains one updater card. Manual comparison, release history
and recovery guidance are collapsed inside it; device-specific changes and
calibration warnings appear only when relevant. Unsupported browsers get a short
desktop Chrome/Edge recommendation. [OpenPolyfill's Firefox WebHID extension](https://github.com/OpenPolyfill/WebHID)
requires a native companion daemon, so it is described as an unvalidated option
rather than an equivalent, installation-free route.

RigExpert's [revision 1 archive](https://rigexpert.com/files/firmware/match/rev_1/old/)
contains earlier packages. They are discovered and fully checked independently
of the latest-version comparison. An up-to-date device may explicitly select
one for its own revision. The state machine requires separate downgrade consent
and independently checks the selected version after installation. No arbitrary
local package or silent downgrade is allowed. Archive presence and package
validation do not establish preservation of newer settings or calibration formats;
that limitation is shown before the user confirms a rollback.
