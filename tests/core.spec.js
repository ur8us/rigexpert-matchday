import { test, expect } from '@playwright/test';
import { assess, capability, celebration, compareVersions, downgradeReleases, identify, MATCH, needsCalibration, selectRelease, validateManifest, versionParts } from '../src/domain.js';
import { bootPacket, crc32, parseBootIdentity, transferFirmware, validateImage } from '../src/firmware.js';
import { downloadFirmware } from '../src/download.js';
import { HidLink } from '../src/hid.js';
import { UpdateSession } from '../src/updater.js';
import { fixture, syntheticSerial } from './fixtures.js';

for (const [a, b, result] of [['1.9', '1.11', -1], ['1.15', '1.15.0a', 0], ['2.0', '1.15', 1], ['1.11.2', '1.11.1', 1], ['1.10', '1.9', 1]]) {
  test(`version order ${a} / ${b}`, () => expect(compareVersions(a, b)).toBe(result));
}
for (const value of ['', 'unknown', '1.2beta', '1.2.3.4', '9999.1', '1.NaN']) {
  test(`reject unknown version ${value || 'empty'}`, () => expect(() => versionParts(value)).toThrow());
}
for (const [prefix, rev] of [['1800', '1'], ['1810', '3']]) {
  test(`identify revision ${rev}`, () => expect(identify(`${syntheticSerial(prefix)},1.11.0a,LIC3\r\n`, 'NAME\tMatch\r\n').revision).toBe(rev));
}
for (const prefix of ['1801', '1811', '9999']) {
  test(`reject unsupported prefix ${prefix}`, () => expect(() => identify(`${syntheticSerial(prefix)},1.11.0a,LIC3`, 'NAME\tMatch\r\n')).toThrow());
}
test('model name alone cannot identify MATCH', () => expect(() => identify('Match 1.15', 'NAME\tMatch\n')).toThrow());
test('conflicting name rejects otherwise valid prefix', () => expect(() => identify(`${syntheticSerial('1800')},1.11.0a,LIC3`, 'NAME\tMATCH U\n')).toThrow());
for (const [current, next, expected] of [['1.9', '1.15', true], ['1.11.0a', '1.15', false], ['1.8', '1.10', false]]) {
  test(`calibration migration ${current} to ${next}`, () => expect(needsCalibration(current, next)).toBe(expected));
}
for (const [locale, word] of [['uk-UA', 'Ukrainian'], ['sl-SI', 'Slovenian'], ['es-MX', 'Spanish'], ['zh-Hant-TW', 'Chinese'], ['en-US', 'Congratulations'], ['zz', 'Congratulations'], ['invalid_locale', 'Congratulations']]) {
  test(`literal English celebration ${locale}`, () => expect(celebration(locale)).toContain(word));
}
test('capability detects secure context and unsupported browser', () => {
  expect(capability({ isSecureContext: false })).toContain('HTTPS');
  expect(capability({ isSecureContext: true, navigator: {} })).toContain('WebHID');
  expect(capability({ isSecureContext: true, navigator: { hid: {} } })).toBe(null);
});
test('release assessment covers current newer available stale and unknown', async () => {
  const { identity, manifest } = await fixture();
  expect(assess(identity, manifest).state).toBe('available');
  expect(assess({ ...identity, version: '1.15.0a' }, manifest).state).toBe('current');
  expect(assess({ ...identity, version: '1.16' }, manifest).state).toBe('newer');
  expect(assess(identity, manifest, Date.now() + 49 * 3600_000).state).toBe('stale');
  expect(assess(identity, manifest, Date.now() - 600_000).state).toBe('stale');
  expect(() => assess({ ...identity, version: '?' }, manifest)).toThrow();
  expect(assess({ ...identity, revision: '3', version: '1.9' }, manifest).state).toBe('unvalidated');
});
test('reject unavailable and untrusted metadata', async () => {
  expect(() => validateManifest(null)).toThrow();
  const { manifest } = await fixture(); manifest.releases[0].url = 'https://example.com/firmware.bin';
  expect(() => validateManifest(manifest)).toThrow();
});
test('CRC standard check vector', () => expect(crc32(new TextEncoder().encode('123456789')).toString(16)).toBe('cbf43926'));
test('valid synthetic package is accepted', async () => {
  const { bytes, manifest } = await fixture();
  expect((await validateImage(bytes, manifest.releases[0], '1')).payload.length).toBe(128);
});
for (const fault of ['size', 'magic', 'count', 'header', 'crc', 'hash', 'revision']) {
  test(`reject ${fault} before any write`, async () => {
    const { bytes, manifest } = await fixture(); const release = manifest.releases[0]; let input = bytes, revision = '1';
    if (fault === 'size') input = bytes.slice(0, -1);
    if (fault === 'magic') bytes[0] ^= 1;
    if (fault === 'count') bytes[4] ^= 1;
    if (fault === 'header') bytes[12] = 0;
    if (fault === 'crc') bytes[512] ^= 1;
    if (fault === 'hash') release.sha256 = '0'.repeat(64);
    if (fault === 'revision') revision = '3';
    await expect(validateImage(input, release, revision)).rejects.toThrow();
  });
}
test('packet boundaries, every ACK and distinct CHECK', async () => {
  const packets = []; const progress = [];
  await transferFirmware({ expectOK: async p => packets.push(p) }, new Uint8Array(128), p => progress.push(p));
  expect(packets.map(p => p[0])).toEqual([3, 4, 4, 5]);
  expect(packets.map(p => p[1])).toEqual([48, 48, 32, 0]);
  expect(packets.every(p => p.length === 64)).toBe(true); expect(progress.at(-1)).toBe(1);
});
test('interruption never retries DATA or sends CHECK or START', async () => {
  const packets = [];
  await expect(transferFirmware({ expectOK: async p => { packets.push(p[0]); if (p[0] === 4) throw Error('unplugged'); } }, new Uint8Array(128))).rejects.toThrow();
  expect(packets).toEqual([3, 4]);
});
test('oversized blocks and malformed boot identity rejected', () => {
  expect(() => bootPacket(3, new Uint8Array(49))).toThrow();
  expect(() => parseBootIdentity(new Uint8Array(64))).toThrow();
});
test('HID request rejects timeout and clears pending operation', async () => {
  const device = new EventTarget(); device.vendorId = MATCH.vendorId; device.productId = MATCH.applicationId;
  device.open = async () => {}; device.sendReport = async () => {};
  const link = await new HidLink(device, new EventTarget()).open();
  await expect(link.exchange(7, new Uint8Array(63), () => undefined, 5)).rejects.toThrow('reply');
  expect(link.pending).toBe(null); await link.close();
});

async function setupSession(fault = '', targetVersion = null) {
  const f = await fixture();
  if (targetVersion) {
    const old = await fixture(targetVersion); const archive = old.manifest.releases[0];
    archive.source = archive.source.replace('/latest/', '/old/'); archive.url = archive.url.replace('/latest/', '/old/');
    f.manifest.archives = [archive]; f.bytes = old.bytes; f.identity.version = '1.15.2a';
  }
  const expected = (targetVersion || '1.15').split('.').map(Number);
  const commands = [], stages = []; let installed = false;
  const app = { identity: async () => f.identity, close: async () => {}, rebootToBootloader: async () => { commands.push('RESET'); } };
  const boot = { close: async () => {}, bootIdentity: async () => ({ magic: fault === 'family' ? 0 : MATCH.revisions['1'].magic, version: installed ? [expected[0],expected[1],2] : versionParts(f.identity.version) }),
    expectOK: async p => { commands.push(p[0]); if (fault === 'interrupt' && p[0] === 4) throw Error('unplug'); if (fault === 'check' && p[0] === 5) throw Error('check failed'); if (p[0] === 5) installed = true; },
    start: async () => { commands.push('START'); } };
  const after = { ...app, identity: async () => ({ ...f.identity, version: fault === 'verify' ? '1.11.0a' : `${targetVersion || '1.15'}.2a`,
    serial: fault === 'swapped' ? syntheticSerial('1810') : f.identity.serial, license: fault === 'license' ? '0' : f.identity.license }) };
  const device = { productId: MATCH.applicationId };
  const transport = { granted: async () => [device], open: async () => app,
    waitFor: async pid => pid === MATCH.bootloaderId ? boot : (fault === 'missing' ? null : after) };
  const session = new UpdateSession({ transport, manifest: f.manifest, notify: e => stages.push(e.stage) });
  await session.connect(device);
  return { ...f, session, commands, stages };
}
test('successful update requires final independent version query', async () => {
  const f = await setupSession(); await f.session.update(f.bytes, { deliberate: true });
  expect(f.commands).toEqual(['RESET',3,4,4,5,'START']); expect(f.stages.at(-1)).toBe('success');
});
test('discovery and missing deliberate action never flash', async () => {
  const f = await setupSession(); expect(f.commands).toEqual([]);
  await expect(f.session.update(f.bytes)).rejects.toThrow(); expect(f.commands).toEqual([]);
});
for (const fault of ['family', 'interrupt', 'check', 'verify', 'missing', 'swapped', 'license']) {
  test(`session fails safely on ${fault}`, async () => {
    const f = await setupSession(fault);
    await expect(f.session.update(f.bytes, { deliberate: true })).rejects.toThrow();
    expect(f.stages).not.toContain('success');
    if (fault === 'family') expect(f.commands).toEqual(['RESET']);
    if (['interrupt', 'check'].includes(fault)) expect(f.commands).not.toContain('START');
  });
}
test('invalid file is rejected before reboot', async () => {
  const f = await setupSession(); f.bytes[600] ^= 1;
  await expect(f.session.update(f.bytes, { deliberate: true })).rejects.toThrow(); expect(f.commands).toEqual([]);
});
test('duplicate hardware branches and incorrect family metadata are rejected', async () => {
  const { manifest } = await fixture();
  manifest.releases.push(manifest.releases[0]); expect(() => validateManifest(manifest)).toThrow();
  manifest.releases.pop(); manifest.releases[0].magic = MATCH.revisions['3'].magic;
  expect(() => validateManifest(manifest)).toThrow();
});
test('concurrent updates are rejected', async () => {
  const f = await setupSession();
  const first = f.session.update(f.bytes, { deliberate: true });
  await expect(f.session.update(f.bytes, { deliberate: true })).rejects.toThrow('already in progress');
  await first;
});
test('calibration consent is enforced independently of the UI', async () => {
  const f = await setupSession(); f.identity.version = '1.9';
  await expect(f.session.update(f.bytes, { deliberate: true })).rejects.toThrow('calibration');
  expect(f.commands).toEqual([]);
});

test('official automatic download omits credentials and validates complete bytes', async () => {
  const f = await fixture(); let request;
  const result = await downloadFirmware(f.manifest.releases[0], '1', { fetcher: async (url, options) => {
    request = { url, options }; return new Response(f.bytes);
  } });
  expect(request.url).toBe(f.manifest.releases[0].url);
  expect(request.options).toMatchObject({ mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
  expect(result.bytes).toEqual(f.bytes);
});
for (const cached of [false, true]) for (const fault of ['short', 'long', 'corrupt', 'http', 'network']) {
  test(`automatic download rejects ${fault} (cached: ${cached})`, async () => {
    const f = await fixture();
    const fetcher = async () => {
      if (fault === 'network') throw new TypeError('Network unavailable');
      if (fault === 'http') return new Response('Not found', { status: 404 });
      if (fault === 'short') return new Response(f.bytes.slice(0, -1));
      if (fault === 'long') return new Response(new Uint8Array(f.bytes.length + 1));
      f.bytes[600] ^= 1; return new Response(f.bytes);
    };
    await expect(downloadFirmware(f.manifest.releases[0], '1', { fetcher, cached })).rejects.toThrow();
  });
}
test('cache uses only a same-origin hash path and verifies the returned package', async () => {
  const f = await fixture(); const release = f.manifest.releases[0]; let request;
  const result = await downloadFirmware(release, '1', { cached: true, fetcher: async (url, options) => {
    request = { url, options }; return new Response(f.bytes);
  } });
  expect(request.url).toBe(`./firmware/${release.sha256}.bin`);
  expect(request.options).toMatchObject({ mode: 'same-origin', credentials: 'omit', redirect: 'error' });
  expect(result.bytes).toEqual(f.bytes);
});
test('malformed cache hash never becomes a request path', async () => {
  const f = await fixture(); f.manifest.releases[0].sha256 = '../image'; let requested = false;
  await expect(downloadFirmware(f.manifest.releases[0], '1', { cached: true, fetcher: async () => { requested = true; } })).rejects.toThrow();
  expect(requested).toBe(false);
});
test('manifest accepts only a boolean cache flag', async () => {
  const f = await fixture(); f.manifest.firmwareCache = 'https://example.com';
  expect(() => validateManifest(f.manifest)).toThrow('delivery');
});
test('download rejects unofficial URL before any network request', async () => {
  const f = await fixture(); f.manifest.releases[0].url = 'https://example.com/image.bin';
  let requested = false;
  await expect(downloadFirmware(f.manifest.releases[0], '1', { fetcher: async () => { requested = true; } })).rejects.toThrow();
  expect(requested).toBe(false);
});
test('downgrade selection uses verified archive only and preserves latest comparison', async () => {
  const f = await setupSession('', '1.12');
  expect(assess(f.identity, f.manifest).state).toBe('current');
  expect(downgradeReleases(f.identity, f.manifest).map(r => r.version)).toEqual(['1.12']);
  expect(selectRelease(f.identity, f.manifest, '1.12').downgrade).toBe(true);
  expect(() => selectRelease(f.identity, f.manifest, '1.9')).toThrow();
  f.manifest.checkedAt = '2000-01-01T00:00:00Z';
  expect(() => selectRelease(f.identity, f.manifest, '1.12')).toThrow();
});
test('downgrade without explicit consent never reboots', async () => {
  const f = await setupSession('', '1.12');
  await expect(f.session.update(f.bytes, { deliberate: true, targetVersion: '1.12' })).rejects.toThrow('Confirm the downgrade');
  expect(f.commands).toEqual([]);
});
test('current firmware cannot silently downgrade by selecting an older file', async () => {
  const f = await setupSession('', '1.12');
  await expect(f.session.update(f.bytes, { deliberate: true })).rejects.toThrow();
  expect(f.commands).toEqual([]);
});
test('explicit downgrade verifies bootloader and final application version', async () => {
  const f = await setupSession('', '1.12');
  const after = await f.session.update(f.bytes, { deliberate: true, targetVersion: '1.12', downgradeAccepted: true });
  expect(after.version).toBe('1.12.2a'); expect(f.stages.at(-1)).toBe('success');
  expect(f.commands).toEqual(['RESET',3,4,4,5,'START']);
});
test('downgrade rejects same-revision but wrong version bytes before reboot', async () => {
  const f = await setupSession('', '1.12'); const latest = await fixture();
  await expect(f.session.update(latest.bytes, { deliberate: true, targetVersion: '1.12', downgradeAccepted: true })).rejects.toThrow();
  expect(f.commands).toEqual([]);
});
test('archive metadata cannot substitute an unofficial or cross-revision URL', async () => {
  const f = await setupSession('', '1.12');
  f.manifest.archives[0].url = f.manifest.archives[0].url.replace('rev_1', 'rev_3');
  expect(() => validateManifest(f.manifest)).toThrow();
});
test('revision 3 remains gated even with an explicit downgrade request', async () => {
  const f = await setupSession('', '1.12');
  expect(() => selectRelease({ ...f.identity, revision: '3', version: '2.0' }, f.manifest, '1.12')).toThrow();
});
