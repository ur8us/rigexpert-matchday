import { test, expect } from '@playwright/test';
import { fixture, installMock } from './fixtures.js';

async function boot(page, options = {}) {
  const f = await fixture();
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
    expect(await page.evaluate(() => window.mockCalls.every(p => p.id === 7))).toBe(true);
  });
}
test('up-to-date device is never offered a flash', async ({ page }) => {
  await boot(page, { version: '1.15.0a' }); await connect(page);
  await expect(page.locator('#status-title')).toContainText('already up to date'); await expect(page.locator('#review')).toBeHidden();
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
  await page.evaluate(() => { const event = new Event('disconnect'); event.device = window.mockApp; window.mockHid.grants = []; window.mockHid.dispatchEvent(event); });
  await expect(page.locator('#status-title')).toContainText('stepped out');
  await page.evaluate(() => { const event = new Event('connect'); event.device = window.mockApp; window.mockHid.grants = [window.mockApp]; window.mockHid.dispatchEvent(event); });
  await expect(page.locator('#review')).toBeVisible();
});
test('invalid image cannot enable update', async ({ page }) => {
  await boot(page); await connect(page); await expect(page.locator('#review')).toBeVisible();
  await page.locator('#firmware-file').setInputFiles({ name: 'invalid.bin', mimeType: 'application/octet-stream', buffer: Buffer.from('not firmware') });
  await expect(page.locator('#file-status')).toContainText('rejected'); await expect(page.locator('#update')).toBeDisabled();
});
test('calibration acknowledgment is required when crossing 1.11', async ({ page }) => {
  const f = await boot(page, { version: '1.9' }); await connect(page); await expect(page.locator('#review')).toBeVisible();
  await page.locator('#firmware-file').setInputFiles({ name: 'test.bin', mimeType: 'application/octet-stream', buffer: Buffer.from(f.bytes) });
  await expect(page.locator('#file-status')).toContainText('Verified'); await expect(page.locator('#update')).toBeDisabled();
  await page.locator('#calibration').check(); await expect(page.locator('#update')).toBeEnabled();
});
for (const scenario of [{}, { interrupt: true }, { checkError: true }, { finalVersion: '1.11.0a' }, { wrongBoot: true }, { bootPermission: true }]) {
  test(`complete browser workflow ${JSON.stringify(scenario)}`, async ({ page }) => {
    const f = await boot(page, scenario); await connect(page); await expect(page.locator('#review')).toBeVisible();
    await page.locator('#firmware-file').setInputFiles({ name: 'test.bin', mimeType: 'application/octet-stream', buffer: Buffer.from(f.bytes) });
    await expect(page.locator('#update')).toBeEnabled(); await page.locator('#update').click();
    if (scenario.bootPermission) { await expect(page.locator('#boot-permission')).toBeVisible(); await page.locator('#boot-permission').click(); }
    if (scenario.interrupt || scenario.checkError || scenario.finalVersion || scenario.wrongBoot) {
      await expect(page.locator('#error')).toBeVisible(); await expect(page.locator('#success')).toBeHidden();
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
