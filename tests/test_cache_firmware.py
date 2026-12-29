"""Cache publishing uses generated test packages, never vendor firmware."""
import datetime as dt
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import cache_firmware
from test_releases import image


class CacheTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.site = Path(self.temp.name)
        (self.site / 'data').mkdir()
        self.path = self.site / 'data/releases.json'
        self.packages = {}
        entries = []
        for revision, version, folder in [('1', '1.15', 'latest'), ('3', '2.0', 'latest'), ('1', '1.12', 'old')]:
            magic = cache_firmware.REVISIONS[revision]
            body = image(version, magic)
            source = f'{cache_firmware.ROOT}match/rev_{revision}/{folder}/'
            url = f'{source}fw_Match_ver.{version}.bin'
            entries.append({'model': 'MATCH', 'revision': revision, 'version': version, 'source': source, 'url': url,
                            **cache_firmware.package(body, version, magic)})
            self.packages[url] = body
        self.manifest = {'schema': 1, 'checkedAt': dt.datetime.now(dt.timezone.utc).isoformat(),
                         'releases': entries[:2], 'archives': entries[2:]}

    def run_cache(self):
        self.path.write_text(json.dumps(self.manifest))
        return cache_firmware.populate(self.site)

    def test_latest_and_archive_are_cached_with_provenance(self):
        with patch.object(cache_firmware, 'get', side_effect=lambda url: (self.packages[url], {})) as get:
            self.assertEqual(self.run_cache(), 2)
        self.assertEqual(get.call_count, 2)
        result = json.loads(self.path.read_text())
        self.assertTrue(result.pop('firmwareCache'))
        self.assertEqual(result, self.manifest)
        for release in [self.manifest['releases'][0], self.manifest['archives'][0]]:
            self.assertEqual((self.site / 'firmware' / f"{release['sha256']}.bin").read_bytes(), self.packages[release['url']])
        self.assertEqual(len(list((self.site / 'firmware').iterdir())), 2)

    def test_changed_valid_package_prevents_any_cache_publication(self):
        release = self.manifest['archives'][0]
        body = bytearray(self.packages[release['url']]); body[100] = 65
        self.packages[release['url']] = bytes(body)
        with patch.object(cache_firmware, 'get', side_effect=lambda url: (self.packages[url], {})):
            with self.assertRaisesRegex(ValueError, 'differs'): self.run_cache()
        self.assertFalse((self.site / 'firmware').exists())
        self.assertNotIn('firmwareCache', json.loads(self.path.read_text()))

    def test_network_failure_leaves_manifest_disabled(self):
        with patch.object(cache_firmware, 'get', side_effect=OSError('Unavailable')):
            with self.assertRaises(OSError): self.run_cache()
        self.assertFalse((self.site / 'firmware').exists())
        self.assertNotIn('firmwareCache', json.loads(self.path.read_text()))

    def test_unofficial_source_rejected_before_fetching(self):
        self.manifest['releases'][0]['url'] = 'https://example.com/image.bin'
        with patch.object(cache_firmware, 'get') as get:
            with self.assertRaises(ValueError): self.run_cache()
        get.assert_not_called()

    def test_invalid_fingerprint_cannot_escape_cache_directory(self):
        self.manifest['releases'][0]['sha256'] = '../other'
        with patch.object(cache_firmware, 'get') as get:
            with self.assertRaises(ValueError): self.run_cache()
        get.assert_not_called()

    def test_stale_manifest_prevents_cache_population(self):
        self.manifest['checkedAt'] = '2000-01-01T00:00:00Z'
        with patch.object(cache_firmware, 'get') as get:
            with self.assertRaises(ValueError): self.run_cache()
        get.assert_not_called()

    def test_wrong_revision_and_corrupt_payload_rejected(self):
        for body in [image('1.15', cache_firmware.REVISIONS['3']), b'invalid']:
            with self.subTest(body_size=len(body)), patch.object(cache_firmware, 'get', return_value=(body, {})):
                with self.assertRaises(ValueError): self.run_cache()
            self.assertFalse((self.site / 'firmware').exists())


if __name__ == '__main__': unittest.main()
