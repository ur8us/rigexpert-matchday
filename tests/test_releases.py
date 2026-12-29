"""Synthetic release-server fixtures. No vendor firmware is stored in tests."""
import importlib.util
import struct
import unittest
import zlib
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('releases', 'scripts/releases.py')
releases = importlib.util.module_from_spec(spec); spec.loader.exec_module(releases)

def image(version='1.16', magic=0x987654AB):
    payload = bytes(range(128)); header = bytearray(512)
    struct.pack_into('<III', header, 0, magic, len(payload), zlib.crc32(payload))
    text = f'Match\n{version}\n2\n01/01/2026\n00:00:00\n'.encode()
    header[12:12+len(text)] = text
    return bytes(header) + payload

class ReleasesTests(unittest.TestCase):
    def test_numeric_version_order(self):
        self.assertGreater(releases.version('1.16'), releases.version('1.9'))

    def test_malformed_version(self):
        with self.assertRaises(ValueError): releases.version('../evil')

    def test_notes_preserve_calibration_and_removal_warnings(self):
        text = 'Version info:\n1.11 - Repeat user calibration\n1.16 - Feature removed\n'
        self.assertEqual(releases.notes(text)[1]['text'], 'Feature removed')
        self.assertIn('calibration', releases.notes(text)[0]['text'])

    def test_package_acceptance(self):
        result = releases.package(image(), '1.16', 0x987654AB)
        self.assertEqual(result['size'], 640); self.assertEqual(len(result['sha256']), 64)

    def test_corruption(self):
        data = bytearray(image()); data[-1] ^= 1
        with self.assertRaises(ValueError): releases.package(data, '1.16', 0x987654AB)

    def test_wrong_revision(self):
        with self.assertRaises(ValueError): releases.package(image(), '1.16', 0x987656EC)

    def test_wrong_version(self):
        with self.assertRaises(ValueError): releases.package(image(), '1.15', 0x987654AB)

    def test_new_release_automatically_discovered_without_firmware_output(self):
        root = releases.ROOT
        def fake_get(url):
            if url == root: return b'<a href="match/">MATCH</a><a href="matchu/">MATCH U</a>', {}
            if url == root+'match/': return b'<a href="rev_1/">1</a><a href="rev_3/">3</a><a href="rev_8/">8</a>', {}
            revision = '3' if '/rev_3/' in url else '1'
            version = '2.1' if revision == '3' else '1.16'
            if url.endswith(('rev_1/', 'rev_3/')): return b'<a href="latest/">latest</a><a href="old/">old</a>', {}
            if url.endswith('old/'): return b'<a href="fw_Match_ver.1.9.bin">old</a><a href="../matchu/fw_Match_ver.1.1.bin">wrong</a>', {}
            if '/old/' in url: return image('1.9', releases.REVISIONS[revision]), {}
            if url.endswith('latest/'):
                return f'<a href="fw_Match_ver.{version}.bin">new</a><a href="info.txt">notes</a><a href="https://evil.test/fw.bin">ignore</a>'.encode(), {}
            if url.endswith('info.txt'): return f'{version} - New capabilities\n'.encode(), {}
            return image(version, releases.REVISIONS[revision]), {'Last-Modified': 'Tue, 29 Dec 2026 10:00:00 GMT'}
        with patch.object(releases, 'get', side_effect=fake_get): result = releases.discover()
        self.assertEqual([r['version'] for r in result['releases']], ['1.16', '2.1'])
        self.assertEqual(result['unrecognizedRevisions'], ['rev_8/'])
        self.assertEqual(result['releases'][0]['notes'], 'New capabilities')
        self.assertNotIn('payload', result['releases'][0])
        self.assertEqual(len(result['archives']), 2)
        self.assertEqual(result['archives'][0]['version'], '1.9')
        self.assertIn('/old/', result['archives'][0]['url'])
        self.assertEqual(len(result['archives'][0]['sha256']), 64)

    def test_missing_firmware_fails(self):
        with patch.object(releases, 'listing', return_value=[]):
            with self.assertRaises(ValueError): releases.discover()

    def test_official_source_only(self):
        with self.assertRaises(ValueError): releases.get('https://example.com/image.bin')

if __name__ == '__main__': unittest.main()
