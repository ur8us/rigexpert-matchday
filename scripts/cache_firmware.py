"""Populate a Pages artifact with verified firmware when distribution is permitted."""
import argparse
import datetime as dt
import json
import re
from pathlib import Path

from releases import ROOT, REVISIONS, get, package, version


def populate(site):
    path = Path(site) / 'data/releases.json'
    manifest = json.loads(path.read_text())
    checked = dt.datetime.fromisoformat(manifest['checkedAt'].replace('Z', '+00:00'))
    age = dt.datetime.now(dt.timezone.utc) - checked
    if manifest.get('schema') != 1 or not dt.timedelta(minutes=-5) <= age <= dt.timedelta(hours=48):
        raise ValueError('A fresh verified manifest is required')
    latest = manifest['releases']
    if len(latest) != len(REVISIONS) or {r['revision'] for r in latest} != set(REVISIONS):
        raise ValueError('Incomplete hardware branches')
    entries = [(r, 'latest') for r in latest] + [(r, 'old') for r in manifest.get('archives', [])]
    seen = set()
    for release, folder in entries:
        revision, release_version = release['revision'], release['version']
        version(release_version)
        key = (revision, release_version)
        if revision not in REVISIONS or key in seen or release['model'] != 'MATCH':
            raise ValueError('Invalid or duplicate hardware release')
        seen.add(key)
        source = f'{ROOT}match/rev_{revision}/{folder}/'
        if release['source'] != source or release['url'] != f'{source}fw_Match_ver.{release_version}.bin':
            raise ValueError('Firmware source is not an official revision-specific URL')
        if not re.fullmatch(r'[a-f0-9]{64}', release['sha256']):
            raise ValueError('Invalid firmware fingerprint')
        if folder == 'old' and version(release_version) >= version(next(r['version'] for r in latest if r['revision'] == revision)):
            raise ValueError('Archive is not an earlier release')
    # Keep bytes in memory until every supported image passes. No device data is used.
    packages = {}
    for release, _ in entries:
        if release['revision'] != '1': continue  # Only the hardware family enabled for flashing.
        body, _ = get(release['url'])
        actual = package(body, release['version'], REVISIONS[release['revision']])
        if any(release.get(key) != value for key, value in actual.items()):
            raise ValueError('Firmware differs from the verified manifest')
        packages[release['sha256']] = body
    cache = Path(site) / 'firmware'
    cache.mkdir()  # A build must start with an empty artifact; do not retain obsolete images.
    for fingerprint, body in packages.items():
        (cache / f'{fingerprint}.bin').write_bytes(body)
    manifest['firmwareCache'] = True
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
    return len(packages)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('site', type=Path, help='Built static site; requires permission to distribute vendor firmware')
    args = parser.parse_args()
    print(f'Prepared {populate(args.site)} validated firmware packages in the site artifact.')
