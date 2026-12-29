import { MATCH, fail, versionParts } from './domain.js';

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export async function validateImage(buffer, release, revision) {
  const bytes = new Uint8Array(buffer).slice();
  const descriptor = MATCH.revisions[revision];
  if (!descriptor || release.revision !== revision || release.magic !== descriptor.magic)
    fail('image', 'This firmware is for a different hardware revision.');
  if (bytes.length !== release.size || bytes.length <= 512 || bytes.length > 2_000_000)
    fail('image', 'The firmware file has the wrong size. Download the official file again.');
  const view = new DataView(bytes.buffer);
  if (view.getUint32(0, true) !== descriptor.magic || view.getUint32(4, true) !== bytes.length - 512)
    fail('image', 'This is not a compatible MATCH update package.');
  const header = new TextDecoder('ascii').decode(bytes.subarray(12, 512)).split('\n');
  if (header[0] !== 'Match' || header[1] !== release.version || header[2] !== String(release.build))
    fail('image', 'The firmware identity does not match the selected release.');
  versionParts(header[1]);
  const payload = bytes.slice(512);
  if (payload.length % 16 || crc32(payload) !== view.getUint32(8, true))
    fail('image', 'The firmware file is damaged. Download it again from RigExpert.');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hash = [...digest].map(b => b.toString(16).padStart(2, '0')).join('');
  if (hash !== release.sha256) fail('image', 'This file is not the verified official release. Refresh the release list and download it again.');
  return { bytes, payload, release };
}

export function parseBootIdentity(bytes) {
  if (bytes.length !== 64 || bytes[0] !== 4 || bytes[1] !== 60)
    fail('boot-identity', 'The bootloader identity could not be verified. No firmware was written.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { magic: view.getUint32(6, true), version: [14, 18, 22].map(p => view.getUint32(p, true)) };
}
export function bootPacket(command, payload = new Uint8Array()) {
  if (payload.length > 48) fail('protocol', 'Firmware block is too large.');
  const bytes = new Uint8Array(64);
  bytes[0] = command;
  if (payload.length) { bytes[1] = payload.length; bytes.set(payload, 2); }
  return bytes;
}
export async function transferFirmware(link, payload, progress = () => {}) {
  if (!payload.length || payload.length % 16) fail('image', 'Invalid firmware payload length.');
  for (let offset = 0; offset < payload.length; offset += 48) {
    // The stream has no sequence numbers. Never retry an uncertain block.
    await link.expectOK(bootPacket(offset === 0 ? 3 : 4, payload.subarray(offset, offset + 48)));
    progress(Math.min(offset + 48, payload.length) / payload.length);
  }
  await link.expectOK(bootPacket(5));
}
