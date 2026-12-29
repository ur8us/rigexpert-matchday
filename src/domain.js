export class UpdaterError extends Error {
  constructor(code, message) { super(message); this.name = 'UpdaterError'; this.code = code; }
}
export const fail = (code, message) => { throw new UpdaterError(code, message); };

export const MATCH = Object.freeze({
  model: 'MATCH', vendorId: 0x0483, applicationId: 0xa1de, bootloaderId: 0xa1da,
  revisions: Object.freeze({
    '1': Object.freeze({ prefix: '1800', magic: 0x987654ab, flashEnabled: true }),
    '3': Object.freeze({ prefix: '1810', magic: 0x987656ec, flashEnabled: false }),
  }),
});

export function versionParts(value) {
  // The trailing "a" is observed in analyzer replies; compare numeric fields.
  const m = /^(\d{1,3})\.(\d{1,3})(?:\.(\d{1,3}))?a?$/.exec(String(value));
  if (!m) fail('version', 'The installed version could not be understood. No update will start.');
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}
export function formatVersion(value, build = null) {
  const [major, minor, reportedBuild] = versionParts(value);
  const explicitBuild = build ?? (/^\d+\.\d+\.\d+a?$/.test(String(value)) ? reportedBuild : null);
  return `${major}.${minor}${explicitBuild === null ? '' : ` (build ${explicitBuild})`}`;
}
export function compareVersions(a, b) {
  const x = versionParts(a), y = versionParts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return Math.sign(x[i] - y[i]);
  return 0;
}
export function sameRelease(a, b) {
  const x = versionParts(a), y = versionParts(b);
  return x[0] === y[0] && x[1] === y[1];
}
export function identify(ver, fullInfo) {
  const m = /^(\d{9}),([^,\r\n]+),LIC([0-9]+)\s*$/m.exec(ver);
  if (!m) fail('identity', 'Device identity is unknown. Close AntScope and FlashTool, then check again.');
  const prefix = m[1].slice(0, 4);
  if (['1801', '1811'].includes(prefix)) fail('unsupported', 'MATCH U uses different firmware and is not supported here. Use RigExpert FlashTool.');
  const revision = Object.keys(MATCH.revisions).find(r => MATCH.revisions[r].prefix === prefix);
  if (!revision || !/^NAME[\t ]+Match\s*$/im.test(fullInfo))
    fail('unsupported', 'This instrument is not a supported MATCH. No firmware was sent.');
  versionParts(m[2]);
  return { model: 'MATCH', revision, version: m[2], serial: m[1], license: m[3] };
}

export function validateManifest(data) {
  if (data?.schema !== 1 || !Array.isArray(data.releases) || !Number.isFinite(Date.parse(data.checkedAt)))
    fail('metadata', 'Release information is unavailable. Try refreshing, or check the official release notes.');
  const seen = new Set();
  if (data.archives !== undefined && !Array.isArray(data.archives)) fail('metadata', 'Invalid release archive.');
  const archived = new Set();
  for (const r of [...data.releases, ...(data.archives || [])]) {
    const isArchive = !data.releases.includes(r);
    const revision = MATCH.revisions[r.revision];
    if (!revision || (!isArchive && seen.has(r.revision)) || r.model !== 'MATCH' || r.magic !== revision.magic ||
        !/^[a-f0-9]{64}$/.test(r.sha256) || !Number.isInteger(r.size) || r.size <= 512 || r.size > 2_000_000 ||
        !Number.isInteger(r.build) || !Array.isArray(r.history) ||
        !r.history.every(h => typeof h.version === 'string' && typeof h.text === 'string') ||
        typeof r.notes !== 'string' || typeof r.publishedAt !== 'string')
      fail('metadata', 'Release information failed validation. Updating is unavailable.');
    versionParts(r.version);
    const base = `https://rigexpert.com/files/firmware/match/rev_${r.revision}/`;
    const folder = isArchive ? 'old' : 'latest';
    if (r.url !== `${base}${folder}/fw_Match_ver.${r.version}.bin` || r.source !== `${base}${folder}/` ||
        (r.notesUrl !== null && r.notesUrl !== `${base}latest/info.txt`))
      fail('metadata', 'Release information does not point to the official MATCH files.');
    if (isArchive) {
      const key = `${r.revision}:${r.version}`;
      const latest = data.releases.find(x => x.revision === r.revision);
      if (archived.has(key) || !latest || compareVersions(r.version, latest.version) >= 0)
        fail('metadata', 'Invalid release archive.');
      archived.add(key);
    } else seen.add(r.revision);
  }
  if (seen.size !== 2) fail('metadata', 'Release information is incomplete.');
  return data;
}
export function downgradeReleases(device, manifest) {
  if (!MATCH.revisions[device.revision]?.flashEnabled || !['current', 'available'].includes(assess(device, manifest).state)) return [];
  return (manifest.archives || []).filter(r => r.revision === device.revision &&
    compareVersions(r.version, device.version) < 0 && !sameRelease(r.version, device.version))
    .sort((a, b) => compareVersions(b.version, a.version));
}
export function selectRelease(device, manifest, targetVersion = null) {
  if (targetVersion === null) return { ...assess(device, manifest), downgrade: false };
  const release = downgradeReleases(device, manifest).find(r => r.version === targetVersion);
  if (!release) fail('ineligible', 'This earlier release is not eligible for the connected MATCH. Check the device and release information again.');
  return { state: 'available', release, downgrade: true };
}
export function freshness(manifest, now = Date.now()) {
  const age = now - Date.parse(manifest.checkedAt);
  return age >= -300_000 && age < 48 * 3600_000;
}
export function assess(device, manifest, now = Date.now()) {
  validateManifest(manifest);
  const release = manifest.releases.find(r => r.revision === device.revision && r.model === device.model);
  if (!release) fail('unsupported', 'No verified release is available for this hardware revision.');
  if (!freshness(manifest, now)) return { state: 'stale', release };
  if (sameRelease(device.version, release.version)) return { state: 'current', release };
  if (compareVersions(device.version, release.version) > 0) return { state: 'newer', release };
  return { state: MATCH.revisions[device.revision]?.flashEnabled ? 'available' : 'unvalidated', release };
}
export function needsCalibration(current, next) {
  return compareVersions(current, '1.11') < 0 && compareVersions(next, '1.11') >= 0;
}
const languages = new Set('af am ar az be bg bn bo bs ca cs cy da de el es et eu fa fi fil fr ga gl gu he hi hr hu hy id is it ja ka kk km kn ko ky la lo lt lv mk ml mn mr ms mt my nb ne nl nn no pa pl ps pt ro ru si sk sl sq sr sv sw ta te th tr uk ur uz vi zh zu'.split(' '));
export function celebration(locale = 'en') {
  const fallback = 'Congratulations! Enjoy your new firmware!';
  try {
    const language = new Intl.Locale(locale).language;
    if (!languages.has(language)) return fallback;
    const name = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }).of(language);
    return name ? `Enjoy your new firmware in ${name} language!` : fallback;
  } catch { return fallback; }
}
export function capability(env = globalThis) {
  if (!env.isSecureContext) return 'Open MATCHDAY over HTTPS (or localhost) to connect an instrument.';
  if (!env.navigator?.hid) return 'This browser doesn’t provide WebHID, the USB connection this updater needs.';
  return null;
}
