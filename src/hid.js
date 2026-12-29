import { MATCH, UpdaterError, fail, identify } from './domain.js';
import { bootPacket, parseBootIdentity } from './firmware.js';

export const isRig = d => d.vendorId === MATCH.vendorId && [MATCH.applicationId, MATCH.bootloaderId].includes(d.productId);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export class HidLink {
  constructor(device, hid = navigator.hid) {
    this.device = device; this.hid = hid; this.pending = null; this.closed = false;
    this.onReport = e => {
      if (this.pending) this.pending.receive(e);
      else if (this.device.productId === MATCH.bootloaderId) this.unsolicited = true;
    };
    this.onDisconnect = e => {
      if (e.device === this.device) {
        this.closed = true;
        this.pending?.reject(new UpdaterError('disconnected', 'The instrument disconnected. Keep its power stable and follow the recovery instructions.'));
      }
    };
  }
  async open() {
    if (!isRig(this.device)) fail('unsupported', 'This USB device is not supported.');
    await this.device.open();
    this.device.addEventListener('inputreport', this.onReport);
    this.hid.addEventListener('disconnect', this.onDisconnect);
    return this;
  }
  async close() {
    this.pending?.reject(new UpdaterError('closed', 'The connection was closed.'));
    this.device.removeEventListener('inputreport', this.onReport);
    this.hid.removeEventListener('disconnect', this.onDisconnect);
    if (this.device.opened) await this.device.close().catch(() => {});
    this.closed = true;
  }
  exchange(reportId, bytes, receive, timeout = 5000) {
    if (this.pending || this.closed) return Promise.reject(new UpdaterError('connection', 'The device connection is unavailable or busy.'));
    return new Promise((resolve, reject) => {
      let timer;
      const finish = (error, value) => {
        if (this.pending !== pending) return;
        clearTimeout(timer); this.pending = null;
        error ? reject(error) : resolve(value);
      };
      const pending = { reject: err => finish(err), receive: e => {
        try { const result = receive(e); if (result !== undefined) finish(null, result); }
        catch (err) { finish(err); }
      } };
      this.pending = pending;
      timer = setTimeout(() => finish(new UpdaterError('timeout', 'The instrument did not reply in time. No uncertain command will be retried.')), timeout);
      this.device.sendReport(reportId, bytes).catch(() => finish(new UpdaterError('usb', 'USB communication failed. Close other analyzer software and check the cable.')));
    });
  }
  async text(command, complete) {
    const encoded = new TextEncoder().encode(command + '\r\n');
    const bytes = new Uint8Array(63); bytes[0] = encoded.length; bytes.set(encoded, 1);
    let response = '';
    return this.exchange(7, bytes, e => {
      if (e.reportId !== 7) return;
      if (!e.data.byteLength) fail('protocol', 'An empty USB reply was received.');
      const count = e.data.getUint8(0);
      if (count > 62 || count > e.data.byteLength - 1) fail('protocol', 'An invalid USB reply was received.');
      response += new TextDecoder().decode(new Uint8Array(e.data.buffer, e.data.byteOffset + 1, count));
      if (response.length > 8192) fail('protocol', 'The device reply exceeded the expected size.');
      if (complete(response)) return response;
    });
  }
  async identity() {
    const ver = await this.text('VER', text => /\n/.test(text));
    // FULLINFO is a multi-report response, ending at SET on MATCH revision 1.
    // A name line is enough for the family check; a quiet gap drains the remainder.
    const info = await this.text('FULLINFO', text => /^NAME[\t ]+[^\r\n]+\r?\n/m.test(text));
    await sleep(250);
    return identify(ver, info);
  }
  async rebootToBootloader() {
    const bytes = new Uint8Array(63); bytes.set(new TextEncoder().encode('RESET'));
    await this.device.sendReport(1, bytes);
  }
  async bootRequest(packet) {
    if (this.unsolicited) fail('protocol', 'Unexpected bootloader data was received. Reconnect before trying again.');
    return this.exchange(0, packet, e => {
      if (e.reportId !== 0 || e.data.byteLength !== 64) fail('protocol', 'An unexpected bootloader report was received.');
      return new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength).slice();
    }, 60_000);
  }
  async bootIdentity() { return parseBootIdentity(await this.bootRequest(bootPacket(1))); }
  async expectOK(packet) {
    const answer = await this.bootRequest(packet);
    if (answer[0] !== 7) fail('boot-error', 'The instrument rejected the update. Keep power connected and use the recovery guidance.');
  }
  async start() { await this.device.sendReport(0, bootPacket(6)); }
}

export class BrowserTransport {
  constructor(hid = navigator.hid) { this.hid = hid; }
  async granted() { return (await this.hid.getDevices()).filter(isRig); }
  async choose(productId = MATCH.applicationId) {
    const devices = await this.hid.requestDevice({ filters: [{ vendorId: MATCH.vendorId, productId }] });
    if (devices.length !== 1) fail('no-device', 'No instrument selected. Connect and switch on your MATCH, then select it in the browser chooser.');
    return devices[0];
  }
  async open(device) { return new HidLink(device, this.hid).open(); }
  async waitFor(productId, timeout = 15_000) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      const all = await this.granted();
      if (all.length > 1) fail('multiple', 'Connect only one RigExpert instrument, then try again.');
      if (all[0]?.productId === productId) return this.open(all[0]);
      await sleep(200);
    }
    return null;
  }
}
