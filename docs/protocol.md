# MATCH protocol and safety boundaries

Implemented independently for interoperability with official update packages.
Public references: [device families](https://github.com/rigexpert/AntScope2/blob/cde61142780fb0b4d1dac06e763d554ba213e5c5/analyzer/analyzerparameters.h),
[application HID protocol](https://github.com/rigexpert/AntScope2/blob/cde61142780fb0b4d1dac06e763d554ba213e5c5/analyzer/hid_analyzer.cpp),
[bootloader command IDs](https://github.com/rigexpert/AntScope2/blob/cde61142780fb0b4d1dac06e763d554ba213e5c5/analyzer/updater/hidfirmwareupdater.h),
[official package directories](https://rigexpert.com/files/firmware/match/).

## Identity

Application VID/PID: `0483:a1de`; bootloader: `0483:a1da`. These IDs are shared
with other RigExpert products and cannot identify MATCH by themselves.

| Family prefix | Model | Firmware directory | Package family (LE32) |
| --- | --- | --- | --- |
| 1800 | MATCH revision 1 | `match/rev_1/` | `0x987654ab` |
| 1810 | MATCH revision 3 | `match/rev_3/` | `0x987656ec` |
| 1801, 1811 | MATCH U | `matchu/` | Rejected; not implemented |

`VER` reports an identifier, firmware version and license profile. `FULLINFO`
confirms the model name. Both are read-only queries. Some units return an
undefined board label, so that string is not used to guess a revision. The
documented family prefix selects the release branch. Individual identifiers
remain in memory and are neither rendered nor sent to a server.

WebHID application output uses `sendReport(7, payload)` with 63 payload bytes:
one byte of text length, then ASCII command with CRLF, then zero padding. Incoming
report 7 uses the same length-prefix convention. Ignore bytes after that declared
length; real reports can contain stale tail bytes. The browser separates the
report ID from the payload, unlike HIDAPI's numbered write buffer.

## Package validation before reboot

| File offset | Meaning |
| --- | --- |
| 0–3 | Hardware-family magic, little endian |
| 4–7 | Payload length, little endian; file size minus 512 |
| 8–11 | Standard CRC-32 of payload |
| 12–511 | ASCII lines: model, release version, build, date, time; padding |
| 512 onward | Opaque manufacturer payload, passed through unchanged |

Require the exact manifest size and SHA-256, expected family, model `Match`,
version/build, declared length, 16-byte alignment, and correct CRC. The manifest
comes from the official HTTPS files. No raw factory image, arbitrary file,
silent downgrade, cross-revision package, or unknown format is accepted. An
explicit downgrade is restricted to a verified official archive entry for the
identified revision and requires separate consent. The package's
512-byte host header is never sent as firmware payload.

## Update sequence

1. Re-query the running device and revalidate eligibility and complete package.
2. Send report 1 with ASCII `RESET`, no length byte or newline, padded to 63
   bytes. Close the application handle and wait for bootloader enumeration.
3. If this USB identity lacks browser permission, pause before writing and ask
   for a new user gesture. Reject multiple granted RigExpert devices.
4. Open the unnumbered bootloader reports (`sendReport(0, 64-byte payload)`).
   GET_ID command 1 returns a 64-byte report beginning with type 4 and length 60.
   Offsets 6, 14, 18, 22 are little-endian family, major, minor and build. Verify
   family and previous release against the reviewed application.
5. Strip the package header. Send up to 48 payload bytes per packet: command 3
   for the first block, command 4 thereafter; byte 1 is block length; data begins
   at byte 2. Zero-pad to 64 bytes. The first block starts an erase.
6. Require one command-7 OK for **each** block; command 8, malformed reports,
   unexpected data, USB errors and timeouts stop the update. Never retry an
   uncertain block. The per-response deadline is 60 seconds.
7. Send command 5 CHECK and require its own OK. Query GET_ID again and require
   the intended family, release and build.
8. Send command 6 START. Reconnect in application mode and independently verify
   the exact original identity, hardware family, intended release, and unchanged
   license. Otherwise report an unverified outcome.

No separate ERASE, raw address selection, serial programming, calibration write,
license exchange or recovery-image reconstruction is implemented.

## Boundaries

- WebHID hides USB serial descriptors. Bootloader GET_ID fields other than those
  validated above are not interpreted as unique identity. Only one instrument
  must be physically connected. The boot permission chooser, family/version
  checks, and final application identity check are complementary, not a proof of
  unique device identity before the first write.
- Revision 3 uses a different family magic. Its bootloader behavior and physical
  update have not been verified here, so its flash path is disabled in code even
  when its metadata is current.
- A block stream has no resume token. After interruption, use official FlashTool
  or vendor support. Do not promise recovery by arbitrary button combinations or
  power cycling. No destructive interruption was tested on physical hardware.
- Firmware integrity checks do not prove manufacturer authenticity against a
  compromised upstream server. No independent vendor signature was established.
- Factory/user settings are outside this protocol. The 1.11 user-calibration
  migration is surfaced explicitly; broad preservation guarantees are not made.
