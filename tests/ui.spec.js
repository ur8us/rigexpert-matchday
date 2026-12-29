import { test, expect } from '@playwright/test';
import { fixture, installMock } from './fixtures.js';
import { RELAY } from '../src/download.js';

async function boot(page, options = {}) {
  const f = await fixture();
  const old = await fixture('1.12');
  const archive = old.manifest.releases[0]; archive.source = archive.source.replace('/latest/', '/old/'); archive.url = archive.url.replace('/latest/', '/old/');
  f.manifest.archives = [archive]; f.oldBytes = old.bytes;
  await page.route(`${RELAY}/firmware/*`, route => {
    if (options.downloadFail) return route.abort();
    const bytes = route.request().url().endsWith(archive.sha256) ? f.oldBytes : f.bytes;
    return route.fulfill({ status: options.downloadStatus || 200, contentType: 'application/octet-stream', headers: { 'Access-Control-Allow-Origin': '*' }, body: options.corruptDownload ? Buffer.from('invalid firmware') : Buffer.from(bytes) });
  });
  if (options.stale) f.manifest.checkedAt = '2000-01-01T00:00:00Z';
  await page.route('**/data/releases.json', route => options.noMetadata ? route.abort() : route.fulfill({ json: f.manifest }));
  await installMock(page, options);
  await page.goto('/');
  await expect(page.locator('#checked-at')).not.toContainText('Checking official');
  return f;
}
async function connect(page) { await page.locator('#connect').click(); }
test('release table and manual check work without USB permission', async ({ page }) => {
  await boot(page, { unsupported: true });
  await expect(page.locator('#connect')).toBeDisabled();
  await expect(page.locator('#release-rows tr')).toHaveCount(2);
  await page.locator('#releases > summary').click();
  await page.locator('#manual-revision').selectOption('1'); await page.locator('#manual-version').fill('1.15.0a');
  await page.getByRole('button', { name: 'Compare versions' }).click();
  await expect(page.locator('#manual-result')).toContainText('already up to date');
});
for (const [options, expected] of [
  [{ noDevice: true }, 'No instrument selected'], [{ denied: true }, 'not granted'],
  [{ prefix: '1801' }, 'MATCH U'], [{ prefix: '1811' }, 'MATCH U'], [{ wrongModel: true }, 'not a supported MATCH'],
]) {
  test(`connection explains ${JSON.stringify(options)}`, async ({ page }) => {
    await boot(page, options); await connect(page); await expect(page.locator('#error')).toContainText(expected);
    await expect(page.locator('#releases')).toBeVisible();
    await expect(page.locator('#connect')).toBeVisible();
    expect(await page.evaluate(() => window.mockCalls.every(p => p.id === 7))).toBe(true);
  });
}
test('current device offers no automatic flash', async ({ page }) => {
  await boot(page, { version: '1.15.0a' }); await connect(page);
  await expect(page.locator('#status-title')).toContainText('already up to date'); await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#connect')).toBeHidden();
  await expect(page.locator('#capability')).toHaveText('MATCH connected over USB.');
  await expect(page.locator('#connection-tip')).toBeHidden();
  await expect(page.locator('#disconnect')).toBeHidden();
  await expect(page.locator('#releases')).toBeHidden();
});
test('newer device is never downgraded', async ({ page }) => {
  await boot(page, { version: '1.16.0a' }); await connect(page);
  await expect(page.locator('#status-detail')).toContainText('not downgrade'); await expect(page.locator('#review')).toBeHidden();
});
test('unknown installed version is not current', async ({ page }) => {
  await boot(page, { version: 'unknown' }); await connect(page);
  await expect(page.locator('#error')).toBeVisible(); await expect(page.locator('#review')).toBeHidden();
});
test('unavailable release metadata is not up to date', async ({ page }) => {
  await boot(page, { noMetadata: true }); await connect(page);
  await expect(page.locator('#status-title')).toContainText('unavailable'); await expect(page.locator('#review')).toBeHidden();
});
test('stale metadata blocks firmware updates', async ({ page }) => {
  await boot(page, { stale: true }); await connect(page);
  await expect(page.locator('#status-detail')).toContainText('48 hours'); await expect(page.locator('#review')).toBeHidden();
});
test('previous permission checks device automatically', async ({ page }) => {
  await boot(page, { granted: true }); await expect(page.locator('#review')).toBeVisible();
  await expect(page.locator('#connect')).toBeHidden();
  await expect(page.locator('#releases')).toBeHidden();
  await page.locator('#help > summary').click();
  await expect(page.locator('#disconnect')).toBeVisible();
  await page.locator('#disconnect').click();
  await expect(page.locator('#connect')).toBeVisible();
  await expect(page.locator('#releases')).toBeVisible();
});
test('multiple connected instruments block discovery', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => { window.mockHid.requestDevice = async () => { window.mockHid.grants = [window.mockApp, window.mockApp]; return [window.mockApp]; }; });
  await connect(page); await expect(page.locator('#error')).toContainText('only one');
  expect(await page.evaluate(() => window.mockCalls.length)).toBe(0);
});
test('revision 3 update remains gated', async ({ page }) => {
  await boot(page, { prefix: '1810', version: '1.9' }); await connect(page);
  await expect(page.locator('#status-detail')).toContainText('awaits hardware validation');
  await expect(page.locator('#review')).toBeHidden();
});
test('reconnect detects an already authorized device', async ({ page }) => {
  await boot(page); await connect(page); await expect(page.locator('#review')).toBeVisible();
  await expect(page.locator('#connect')).toBeHidden();
  await expect(page.locator('#releases')).toBeHidden();
  await page.evaluate(() => { const event = new Event('disconnect'); event.device = window.mockApp; window.mockHid.grants = []; window.mockHid.dispatchEvent(event); });
  await expect(page.locator('#status-title')).toContainText('stepped out');
  await expect(page.locator('#connect')).toBeVisible();
  await expect(page.locator('#releases')).toBeVisible();
  await page.evaluate(() => { const event = new Event('connect'); event.device = window.mockApp; window.mockHid.grants = [window.mockApp]; window.mockHid.dispatchEvent(event); });
  await expect(page.locator('#review')).toBeVisible();
  await expect(page.locator('#connect')).toBeHidden();
});
test('calibration acknowledgment is required when crossing 1.11', async ({ page }) => {
  await boot(page, { version: '1.9' }); await connect(page); await expect(page.locator('#review')).toBeVisible();
  await expect(page.locator('#file-status')).toContainText('automatically'); await expect(page.locator('#update')).toBeDisabled();
  await page.locator('#calibration').check(); await expect(page.locator('#update')).toBeEnabled();
});
for (const scenario of [{}, { interrupt: true }, { checkError: true }, { finalVersion: '1.11.0a' }, { wrongBoot: true }, { bootPermission: true }]) {
  test(`complete browser workflow ${JSON.stringify(scenario)}`, async ({ page }) => {
    await boot(page, scenario); await connect(page); await expect(page.locator('#review')).toBeVisible();
      await expect(page.locator('#update')).toBeEnabled(); await page.locator('#update').click();
    if (scenario.bootPermission) { await expect(page.locator('#boot-permission')).toBeVisible({ timeout: 10000 }); await expect(page.locator('#boot-permission')).toHaveText('Continue update'); await page.locator('#boot-permission').click(); }
    if (scenario.interrupt || scenario.checkError || scenario.finalVersion || scenario.wrongBoot) {
      await expect(page.locator('#error')).toBeVisible(); await expect(page.locator('#success')).toBeHidden();
      await expect(page.locator('#releases')).toBeVisible();
      await expect(page.locator('#connect')).toBeVisible();
    } else await expect(page.locator('#success')).toBeVisible();
  });
}
test('mobile layout, keyboard focus and reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' });
  await boot(page, { unsupported: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator('.ticker > div').evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  await page.keyboard.press('Tab'); await expect(page.getByText('Skip to updater')).toBeFocused();
  await page.screenshot({ path: `test-results/mobile-${test.info().project.name}.png`, fullPage: true });
});
test('background motion can be paused', async ({ page }) => {
  await boot(page); await page.locator('#motion').click();
  await expect(page.locator('#motion')).toHaveAttribute('aria-pressed', 'true');
});
test('desktop layout has no script errors', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await boot(page); await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
  await page.screenshot({ path: `test-results/desktop-${test.info().project.name}.png`, fullPage: true });
});

test('unsupported browser gives a polite route and explains extension limitations', async ({ page }) => {
  await boot(page, { unsupported: true });
  await expect(page.locator('#browser-help')).toContainText('Google Chrome');
  await page.getByText('Can I use a browser extension?').click();
  await expect(page.locator('#browser-help')).toContainText('separate local companion');
  await expect(page.locator('#browser-help')).toContainText('not been tested with MATCH');
});
test('one compact updater card with secondary information collapsed', async ({ page }) => {
  await boot(page);
  await expect(page.locator('main > section')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your next good update.');
  await expect(page.locator('#releases')).not.toHaveAttribute('open', '');
  await expect(page.locator('#help')).not.toHaveAttribute('open', '');
});
test('firmware is requested only after Update and flashes without a saved file', async ({ page }) => {
  const requests = [], downloads = [];
  page.on('request', r => { if (r.url().startsWith(RELAY)) requests.push({ url: r.url(), method: r.method() }); });
  page.on('download', d => downloads.push(d.suggestedFilename()));
  const f = await boot(page); await connect(page);
  await expect(page.locator('#update')).toBeEnabled();
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => window.mockCalls.every(p => p.id === 7))).toBe(true);
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await page.locator('#update').click(); await expect(page.locator('#success')).toBeVisible();
  expect(requests).toEqual([{ url: `${RELAY}/firmware/${f.manifest.releases[0].sha256}`, method: 'POST' }]);
  expect(downloads).toEqual([]);
  await expect(page.locator('#releases')).toBeHidden();
});
for (const options of [{ downloadFail: true }, { corruptDownload: true }, { downloadStatus: 502 }]) {
  test(`failed firmware delivery never restarts the analyzer ${JSON.stringify(options)}`, async ({ page }) => {
    await boot(page, options); await connect(page); await page.locator('#update').click();
    await expect(page.locator('#error')).toBeVisible();
    await expect(page.locator('#update')).toBeEnabled();
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.mockCalls.every(p => p.id === 7))).toBe(true);
  });
}
test('relay retry can recover without reconnecting or selecting a file', async ({ page }) => {
  const f = await boot(page, { downloadFail: true }); await connect(page); await page.locator('#update').click();
  await expect(page.locator('#error')).toBeVisible();
  await page.route(`${RELAY}/firmware/*`, route => route.fulfill({ contentType: 'application/octet-stream', headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(f.bytes) }));
  await page.locator('#update').click(); await expect(page.locator('#success')).toBeVisible();
});
test('unplugging during a pending relay request prevents reboot or flashing', async ({ page }) => {
  const f = await boot(page);
  let releaseDownload, requestStarted;
  const started = new Promise(resolve => { requestStarted = resolve; });
  await page.route(`${RELAY}/firmware/*`, async route => {
    await new Promise(resolve => { releaseDownload = resolve; requestStarted(); });
    await route.fulfill({ contentType: 'application/octet-stream', headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(f.bytes) }).catch(() => {});
  });
  await connect(page); await page.locator('#update').click(); await started;
  await page.evaluate(() => { const event = new Event('disconnect'); event.device = window.mockApp; window.mockHid.grants = []; window.mockHid.dispatchEvent(event); });
  releaseDownload();
  await expect(page.locator('#status-title')).toContainText('stepped out');
  await expect(page.locator('#review')).toBeHidden(); await expect(page.locator('#releases')).toBeVisible();
  expect(await page.evaluate(() => window.mockCalls.every(p => p.id === 7))).toBe(true);
});
test('current analyzer can explicitly downgrade through the relay without saving a file', async ({ page }) => {
  const requests = []; page.on('request', r => { if (r.url().startsWith(RELAY)) requests.push(r.url()); });
  const f = await boot(page, { version: '1.15.2a', finalVersion: '1.12.2a' }); await connect(page);
  await expect(page.locator('#status-title')).toContainText('already up to date');
  await expect(page.locator('#older-version')).toBeHidden();
  await page.locator('#downgrade-options > summary').click();
  await page.locator('#older-version').selectOption('1.12');
  await page.locator('#review-downgrade').click();
  await expect(page.locator('#update')).toBeDisabled();
  expect(requests).toEqual([]);
  await page.locator('#downgrade-consent').check();
  await page.locator('#update').click(); await expect(page.locator('#success')).toBeVisible();
  expect(requests).toEqual([`${RELAY}/firmware/${f.manifest.archives[0].sha256}`]);
  await expect(page.locator('#support-pill')).toContainText('1.12 (build 2)');
});
test('downgrade can be cancelled without resetting or writing the analyzer', async ({ page }) => {
  await boot(page, { version: '1.15.2a' }); await connect(page);
  await expect(page.locator('#older-version')).toBeHidden();
  await page.locator('#downgrade-options > summary').click();
  await page.locator('#older-version').selectOption('1.12'); await page.locator('#review-downgrade').click();
  await page.locator('#cancel-downgrade').click();
  await expect(page.locator('#status-title')).toContainText('already up to date');
  await expect(page.locator('#review')).toBeHidden();
  expect(await page.evaluate(() => window.mockCalls.every(p => p.id === 7))).toBe(true);
});
test('stale metadata prevents opening a downgrade path', async ({ page }) => {
  await boot(page, { stale: true, version: '1.15.2a' }); await connect(page);
  await expect(page.locator('#downgrade-options')).toBeHidden();
});

test('original update click can open the browser permission prompt without another button', async ({ page }) => {
  await boot(page, { bootPermission: true, bootActivation: true }); await connect(page);
  await expect(page.locator('#update')).toBeEnabled(); await page.locator('#update').click();
  await expect(page.locator('#success')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#boot-permission')).toBeHidden();
  expect(await page.evaluate(() => window.mockRequests.length)).toBe(2);
});
test('slow authorized update connection reconnects automatically without another chooser', async ({ page }) => {
  await boot(page, { bootDelay: 3500 }); await connect(page);
  await expect(page.locator('#update')).toBeEnabled(); await page.locator('#update').click();
  await expect(page.locator('#success')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#boot-permission')).toBeHidden();
  expect(await page.evaluate(() => window.mockRequests.length)).toBe(1);
});
for (const options of [{ cancelBootPicker: true }, { denyBootPicker: true }]) {
  test(`browser permission fallback can be retried without another reboot ${JSON.stringify(options)}`, async ({ page }) => {
    await boot(page, { bootPermission: true, bootActivation: true, ...options }); await connect(page);
    await expect(page.locator('#update')).toBeEnabled(); await page.locator('#update').click();
    await expect(page.locator('#boot-permission')).toHaveText('Continue update');
    await expect(page.locator('#boot-permission')).toBeVisible({ timeout: 10000 });
    expect(await page.evaluate(() => window.mockCalls.some(p => p.id === 0))).toBe(false);
    await page.locator('#boot-permission').click(); await expect(page.locator('#success')).toBeVisible();
    expect(await page.evaluate(() => window.mockCalls.filter(p => p.id === 1).length)).toBe(1);
  });
}

test('after a downgrade, upgrade and further downgrade remain available without reconnecting', async ({ page }) => {
  const older = await fixture('1.9');
  const f = await boot(page, { version: '1.15.2a', finalVersions: ['1.12.2a', '1.15.2a'] });
  const archive = older.manifest.releases[0]; archive.source = archive.source.replace('/latest/', '/old/'); archive.url = archive.url.replace('/latest/', '/old/');
  f.manifest.archives.push(archive);
  await page.route('**/data/releases.json', route => route.fulfill({ json: f.manifest }));
  await page.reload(); await connect(page);
  await expect(page.locator('#older-version')).toBeHidden();
  await page.locator('#downgrade-options > summary').click();
  await page.locator('#older-version').selectOption('1.12'); await page.locator('#review-downgrade').click();
  await page.locator('#downgrade-consent').check(); await page.locator('#update').click();
  await expect(page.locator('#success')).toBeVisible();
  await expect(page.locator('#current-version')).toHaveText('1.12 (build 2)');
  await expect(page.locator('#next-version')).toHaveText('1.15 (build 2)');
  await expect(page.locator('#connect')).toBeHidden();
  await expect(page.locator('#downgrade-options')).toBeVisible();
  await expect(page.locator('#older-version')).toBeHidden();
  await page.locator('#downgrade-options > summary').click();
  await expect(page.locator('#older-version')).toBeVisible();
  await expect(page.locator('#older-version option[value="1.9"]')).toHaveCount(1);
  await expect(page.locator('#update')).toHaveText('Update my MATCH ↗');
  await expect(page.locator('#update')).toBeEnabled(); await page.locator('#update').click();
  await expect(page.locator('#success')).toBeVisible();
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#downgrade-options')).toBeVisible();
  await expect(page.locator('#older-version')).toBeHidden();
  await page.locator('#downgrade-options > summary').click();
  await expect(page.locator('#older-version')).toBeVisible();
  await expect(page.locator('#connect')).toBeHidden();
});
