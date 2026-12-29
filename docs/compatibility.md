# Browser and operating-system support

Latest test date: 2026-12-29. API support and physical validation are different.
The [Chrome WebHID documentation](https://developer.chrome.com/docs/capabilities/hid)
and [MDN compatibility data](https://developer.mozilla.org/en-US/docs/Web/API/WebHID_API)
are the browser capability references. Feature detection in the page is authoritative
for the visitor's installed build and policy settings.

| Browser / OS | Manual version check | MATCH rev 1 USB update | Validation here |
| --- | --- | --- | --- |
| Chrome / Chromium, Linux | Yes | Supported with hidraw permission | Chromium 145 physical update; Chromium 139 physical version check and UI/mocks |
| Chrome / Edge, Windows | Yes | Expected WebHID support, normal HID driver | Not physically tested |
| Chrome / Edge, macOS | Yes | Expected WebHID support, normal HID driver | Not physically tested |
| Edge, Linux | Yes | Expected WebHID support, same permissions | Not installed/tested |
| Firefox, desktop | Yes | No native WebHID update | Firefox 146 automated UI/mocks; system Snap launcher blocked |
| Safari, macOS | Yes | No native WebHID update | WebKit 26 automated UI/mocks; not branded Safari |
| iOS / iPadOS browsers | Yes | Not supported for this release | Narrow-screen layout simulation only |
| Android browsers | Yes | Not supported/validated for this release | Narrow-screen layout simulation only |

Other Chromium browsers are not certified by inference. Check actual feature
availability and device policies. MATCH revision 3 is limited to version checking;
MATCH U and all other models are rejected.

## Linux permissions

The browser must be able to open the two relevant hidraw devices. A focused udev
rule granting the active desktop user access is preferable to a world-writable
rule for all USB devices:

```udev
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="a1de", TAG+="uaccess"
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="0483", ATTRS{idProduct}=="a1da", TAG+="uaccess"
```

An administrator can install these in the system's udev rules directory using a
filename ordered before the seat/access rules, reload udev rules, and reconnect
the instrument. Desktop-session behavior differs by distribution. Do not run
the browser as root or change unrelated HID permissions. Snap/Flatpak confinement
may impose additional limits. See the Linux permissions section of the Chrome
WebHID guide above.

## Windows and macOS

Keep the normal HID driver. Do not install WinUSB/Zadig drivers for this updater.
Close other applications holding the instrument, including AntScope and FlashTool.
Use a USB data cable, connect directly when troubleshooting, and leave the device
powered. The bootloader may need a second browser permission after RESET.

## Permission and identity limits

The site can list only previously granted devices; it cannot enumerate every USB
instrument silently. First-time permission and first-time bootloader permission
require browser permission and transient user activation. The updater reuses
the original Update click when it remains active; otherwise Continue update
provides a fresh click. Previously permitted connections are retried automatically. An empty chooser is not a device-version result.
Physically connect only the intended instrument. The site uses a Web Lock to
prevent concurrent operations in its own tabs; it cannot lock out native software.

## Browser extensions

Firefox community extensions can supply a WebHID-compatible interface, but they
also require native software. For example, [OpenPolyfill WebHID](https://github.com/OpenPolyfill/WebHID)
uses an extension plus a local companion daemon. This combination has not been
tested with MATCH bootloader transitions, transfers or reconnect verification.
API presence alone is not proof of hardware compatibility; desktop Chrome/Edge
remains the supported recommendation. No Safari extension path was validated.
The page explains this when WebHID is unavailable.
