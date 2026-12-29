import { crc32 } from '../src/firmware.js';
import { MATCH } from '../src/domain.js';

export const syntheticSerial = prefix => prefix + '0'.repeat(5);
export async function fixture(releaseVersion = '1.15') {
  const bytes = new Uint8Array(512 + 128), view = new DataView(bytes.buffer);
  for (let i = 512; i < bytes.length; i++) bytes[i] = i % 251;
  view.setUint32(0, MATCH.revisions['1'].magic, true);
  view.setUint32(4, 128, true); view.setUint32(8, crc32(bytes.subarray(512)), true);
  bytes.set(new TextEncoder().encode(`Match\n${releaseVersion}\n2\n01/01/2026\n00:00:00\n`), 12);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
  const releases = ['1', '3'].map(revision => {
    const version = revision === '1' ? releaseVersion : '2.0';
    const source = `https://rigexpert.com/files/firmware/match/rev_${revision}/latest/`;
    return { model: 'MATCH', revision, version, source, url: `${source}fw_Match_ver.${version}.bin`,
      notesUrl: `${source}info.txt`, size: bytes.length, magic: MATCH.revisions[revision].magic, build: 2,
      publishedAt: '2026-01-01', notes: 'Improved Bluetooth communication.', history: [{ version, text: 'Improved Bluetooth communication.' }], sha256: hash };
  });
  return { bytes, manifest: { schema: 1, checkedAt: new Date().toISOString(), releases },
    identity: { model: 'MATCH', revision: '1', version: '1.11.0a', serial: syntheticSerial('1800'), license: '3' } };
}

export async function installMock(page, scenario = {}) {
  await page.addInitScript(options => {
    const serial = prefix => prefix + '0'.repeat(5);
    class Device extends EventTarget {
      constructor(pid) { super(); this.vendorId = 0x0483; this.productId = pid; this.opened = false; this.productName = 'Synthetic MATCH'; this.collections = []; }
      async open() { if (options.openError) throw new DOMException('Denied', 'NotAllowedError'); this.opened = true; }
      async close() { this.opened = false; }
      reply(id, bytes) {
        const event = new Event('inputreport'); event.reportId = id; event.data = new DataView(bytes.buffer); event.device = this;
        queueMicrotask(() => this.dispatchEvent(event));
      }
      replyText(text) {
        const bytes = new TextEncoder().encode(text);
        for (let p = 0; p < bytes.length; p += 20) {
          const part = bytes.slice(p, p + 20), report = new Uint8Array(63);
          report.fill(88); report[0] = part.length; report.set(part, 1); this.reply(7, report);
        }
      }
      async sendReport(id, data) {
        window.mockCalls.push({ id, opcode: data[0] });
        if (id === 7) {
          const command = new TextDecoder().decode(data.slice(1, 1 + data[0])).trim();
          if (command === 'VER') this.replyText(`${serial(options.prefix || '1800')},${updated ? (options.finalVersions?.[updateCount - 1] || options.finalVersion || '1.15.0a') : (options.version || '1.11.0a')},LIC3\r\n`);
          if (command === 'FULLINFO') this.replyText(`NAME\t${options.wrongModel ? 'Other' : 'Match'}\r\nHW\tTest\r\n`);
        } else if (id === 1) {
          hid.active = boot; hid.grants = options.bootPermission || options.bootDelay ? [] : [boot];
          if (options.bootDelay) setTimeout(() => { hid.grants = [boot]; }, options.bootDelay);
          const event = new Event('disconnect'); event.device = app; hid.dispatchEvent(event);
        } else if (id === 0) {
          const opcode = data[0]; const reply = new Uint8Array(64); const view = new DataView(reply.buffer);
          if (opcode === 1) {
            reply[0] = 4; reply[1] = 60;
            view.setUint32(6, options.wrongBoot ? 123 : 0x987654ab, true);
            const parts = (updated ? (options.finalVersions?.[updateCount - 1] || options.finalVersion || '1.15.2') : (options.version || '1.11.0')).split('.').map(Number);
            view.setUint32(14, parts[0], true); view.setUint32(18, parts[1], true); view.setUint32(22, updated ? 2 : 0, true);
          } else if (opcode === 3 || opcode === 4 || opcode === 5) {
            if (options.interrupt && opcode === 4) {
              hid.grants = []; const event = new Event('disconnect'); event.device = boot; hid.dispatchEvent(event); throw new Error('Disconnected');
            }
            reply[0] = options.checkError && opcode === 5 ? 8 : 7;
            if (opcode === 5) { updated = true; updateCount++; }
          } else if (opcode === 6) { hid.active = app; hid.grants = [app]; return; }
          this.reply(0, reply);
        }
      }
    }
    class Hid extends EventTarget {
      async getDevices() { return this.grants; }
      async requestDevice(request) {
        window.mockRequests.push(request);
        if (this.active === boot && !this.bootAttempted) {
          this.bootAttempted = true;
          if (options.cancelBootPicker) return [];
          if (options.denyBootPicker) throw new DOMException('Gesture expired', 'SecurityError');
        }
        if (options.denied) throw new DOMException('Denied', 'NotAllowedError');
        if (options.noDevice) return [];
        this.grants = [this.active]; return this.grants;
      }
    }
    let updated = false, updateCount = 0;
    const app = new Device(0xa1de), boot = new Device(0xa1da), hid = new Hid();
    hid.active = app; hid.grants = options.granted ? [app] : [];
    window.mockCalls = []; window.mockRequests = [];
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: !!options.bootActivation }, configurable: true }); window.mockHid = hid; window.mockApp = app;
    Object.defineProperty(navigator, 'hid', { value: options.unsupported ? undefined : hid, configurable: true });
  }, scenario);
}
