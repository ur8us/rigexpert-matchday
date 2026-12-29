"""Discover official MATCH releases; emit metadata only, never firmware files."""
import argparse
import datetime as dt
import hashlib
import json
import re
import struct
import sys
import urllib.request
import urllib.parse
import zlib
from html.parser import HTMLParser
from pathlib import Path
from email.utils import parsedate_to_datetime

ROOT = 'https://rigexpert.com/files/firmware/'
REVISIONS = {'1': 0x987654AB, '3': 0x987656EC}
LIMIT = 2_000_000

class Links(HTMLParser):
    def __init__(self, html):
        super().__init__(); self.links = []; self.feed(html)
    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.links.extend(value for key, value in attrs if key == 'href' and value)

class OfficialRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith(ROOT):
            raise ValueError('Redirect left the official firmware directory')
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def get(url):
    if not url.startswith(ROOT): raise ValueError('Unofficial source')
    opener = urllib.request.build_opener(OfficialRedirect)
    request = urllib.request.Request(url, headers={'User-Agent': 'MATCHDAY release metadata checker', 'Cache-Control': 'no-cache'})
    with opener.open(request, timeout=30) as response:
        body = response.read(LIMIT + 1)
        if len(body) > LIMIT: raise ValueError('Response too large')
        return body, response.headers

def listing(url):
    return Links(get(url)[0].decode('utf-8')).links

def version(value):
    if not re.fullmatch(r'\d{1,3}\.\d{1,3}(?:\.\d{1,3})?', value): raise ValueError('Unrecognized release version')
    return tuple(map(int, (value + '.0').split('.')[:3]))

def notes(text):
    result = []
    for line in text.splitlines():
        match = re.match(r'^\s*(\d+\.\d+(?:\.\d+)?)\s*[-–]\s*(.+)$', line)
        if match:
            version(match[1])
            result.append({'version': match[1], 'text': match[2].replace('\u200b', '')})
    return result

def package(body, expected_version, magic):
    if not 512 < len(body) <= LIMIT: raise ValueError('Invalid package size')
    family, size, crc = struct.unpack('<III', body[:12])
    if family != magic or size != len(body) - 512 or size % 16:
        raise ValueError('Incompatible package header')
    if zlib.crc32(body[512:]) != crc: raise ValueError('Invalid package CRC')
    header = body[12:512].decode('ascii').split('\n')
    if header[0] != 'Match' or header[1] != expected_version or not header[2].isdigit():
        raise ValueError('Package model/version mismatch')
    return {'size': len(body), 'sha256': hashlib.sha256(body).hexdigest(), 'magic': magic, 'build': int(header[2])}

def discover():
    if 'match/' not in listing(ROOT): raise ValueError('MATCH directory missing')
    revisions = listing(ROOT + 'match/')
    releases, archives = [], []
    unknown = [x for x in revisions if re.fullmatch(r'rev_\d+/', x) and x[4:-1] not in REVISIONS]
    for revision, magic in REVISIONS.items():
        if f'rev_{revision}/' not in revisions: raise ValueError('Expected hardware revision missing')
        source = f'{ROOT}match/rev_{revision}/latest/'
        links = listing(source)
        candidates = []
        for filename in links:
            match = re.fullmatch(r'fw_Match_ver\.(\d+\.\d+(?:\.\d+)?)\.bin', filename)
            if match: candidates.append((version(match[1]), match[1], filename))
        if not candidates: raise ValueError('No official firmware found')
        _, release_version, filename = max(candidates)
        body, headers = get(source + filename)
        info = package(body, release_version, magic)
        notes_url = source + 'info.txt' if 'info.txt' in links else None
        history = notes(get(notes_url)[0].decode('utf-8-sig')) if notes_url else []
        published = headers.get('Last-Modified')
        published = parsedate_to_datetime(published).date().isoformat() if published else 'Not published'
        summary = next((h['text'] for h in history if h['version'] == release_version), 'RigExpert has not published release notes for this version. Review the official directory before updating.')
        releases.append({'model': 'MATCH', 'revision': revision, 'version': release_version,
                         'source': source, 'url': source + filename, 'notesUrl': notes_url,
                         'publishedAt': published, 'dateMeaning': 'Official file last-modified date; not a confirmed release date',
                         'notes': summary, 'history': history, **info})
        branch = f'{ROOT}match/rev_{revision}/'
        if 'old/' in listing(branch):
            archive_source = branch + 'old/'
            for filename in sorted(set(listing(archive_source))):
                match = re.fullmatch(r'fw_Match_ver\.(\d+\.\d+(?:\.\d+)?)\.bin', filename)
                if not match or version(match[1]) >= version(release_version): continue
                body, headers = get(archive_source + filename)
                info = package(body, match[1], magic)
                published = headers.get('Last-Modified')
                published = parsedate_to_datetime(published).date().isoformat() if published else 'Not published'
                summary = next((h['text'] for h in history if h['version'] == match[1]), 'No release notes published for this earlier version.')
                archives.append({'model': 'MATCH', 'revision': revision, 'version': match[1],
                                 'source': archive_source, 'url': archive_source + filename, 'notesUrl': notes_url,
                                 'publishedAt': published, 'dateMeaning': 'Official file last-modified date; not a confirmed release date',
                                 'notes': summary, 'history': history, **info})
    return {'schema': 1, 'checkedAt': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
            'source': ROOT, 'unrecognizedRevisions': unknown, 'releases': releases, 'archives': archives}

def main():
    parser = argparse.ArgumentParser(); parser.add_argument('--check', action='store_true'); args = parser.parse_args()
    path = Path('data/releases.json')
    result = discover()
    if path.exists():
        old = json.loads(path.read_text())
        for release in result['releases']:
            previous = next((r for r in old['releases'] if r['revision'] == release['revision']), None)
            if previous and version(release['version']) < version(previous['version']):
                raise ValueError('Official latest version moved backwards; manual review required')
            if previous and release['version'] == previous['version'] and release['sha256'] != previous['sha256']:
                raise ValueError('Official bytes changed without a version change; manual review required')
        previous_files = {(r['revision'], r['version']): r['sha256'] for r in old['releases'] + old.get('archives', [])}
        for release in result['releases'] + result['archives']:
            previous_hash = previous_files.get((release['revision'], release['version']))
            if previous_hash and previous_hash != release['sha256']:
                raise ValueError('Official archived bytes changed without a version change; manual review required')
    if args.check:
        print(json.dumps({'releases': [{'revision': r['revision'], 'version': r['version']} for r in result['releases']], 'checked': True}))
    else:
        path.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n')
        print('Updated official release metadata; no firmware files saved.')

if __name__ == '__main__':
    try: main()
    except Exception as error:
        print(f'Release refresh failed: {error}', file=sys.stderr); sys.exit(1)
