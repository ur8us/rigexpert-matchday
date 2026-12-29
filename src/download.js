import { MATCH, fail } from './domain.js';
import { validateImage } from './firmware.js';

export const RELAY = 'https://matchday-firmware-relay.ur8us.chatgpt.site';

// The relay resolves only verified hashes to official URLs; it never stores firmware.
export async function downloadFirmware(release, revision, { signal, fetcher = fetch } = {}) {
  if (!MATCH.revisions[revision]?.flashEnabled || release.revision !== revision ||
      !/^\d{1,3}\.\d{1,3}(?:\.\d{1,3})?$/.test(release.version) ||
      !['latest', 'old'].some(folder => release.url === `https://rigexpert.com/files/firmware/match/rev_${revision}/${folder}/fw_Match_ver.${release.version}.bin`) ||
      !/^[a-f0-9]{64}$/.test(release.sha256) ||
      !Number.isInteger(release.size) || release.size <= 512 || release.size > 2_000_000)
    fail('image', 'No verified download is available for this hardware revision.');
  const url = `${RELAY}/firmware/${release.sha256}`;
  const response = await fetcher(url, {
    signal, method: 'POST', mode: 'cors', credentials: 'omit', redirect: 'error',
    cache: 'no-store', referrerPolicy: 'no-referrer',
  });
  if (!response.ok || !response.body) fail('download', 'The official firmware could not be downloaded.');
  const bytes = new Uint8Array(release.size), reader = response.body.getReader();
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) fail('image', 'The downloaded firmware is larger than the verified release.');
      bytes.set(value, length); length += value.length;
    }
  } finally {
    try { await reader.cancel(); } catch { /* The connection may already have failed. */ }
    reader.releaseLock();
  }
  // Use the same complete-package checks as a locally selected file.
  return validateImage(bytes.subarray(0, length), release, revision);
}
