import { assess, capability, celebration, compareVersions, downgradeReleases, formatVersion, freshness, MATCH, needsCalibration, sameRelease, selectRelease, validateManifest } from './domain.js';
import { downloadFirmware } from './download.js';
import { BrowserTransport } from './hid.js';
import { UpdateSession } from './updater.js';

const $ = id => document.getElementById(id);
const text = (id, value) => { $(id).textContent = value; };
const show = (id, visible = true) => { $(id).hidden = !visible; };
let preparing = false;
let manifest = null, session = null, image = null, connecting = false, releaseLock = null, bootWaiter = null, downloadController = null, targetVersion = null;
const transport = navigator.hid ? new BrowserTransport() : null;
const unavailable = capability();
text('capability', unavailable || 'Desktop WebHID is available. You’re ready to connect.');
$('connect').disabled = !!unavailable;
show('browser-help', !!unavailable && !navigator.hid);
show('connection-tip', !unavailable);
if (unavailable) {
  text('status-title', 'Let’s get you connected.');
  text('status-detail', 'You can still check firmware versions here without USB. To update your MATCH, please use a supported desktop browser.');
}

function connectedControls(connected) {
  show('connect', !connected); show('disconnect', connected);
  show('connection-tip', !connected && !unavailable);
  text('capability', unavailable || (connected ? 'MATCH connected over USB.' : 'Desktop WebHID is available. You’re ready to connect.'));
  show('device-reported-version', connected);
}
function refreshChoices() {
  if (!session?.identity || !session.link || session.busy) return;
  const result = manifest ? assess(session.identity, manifest) : { state: 'metadata' };
  targetVersion = null;
  show('review', false);
  if (result.state === 'available') reviewRelease(session.identity, result.release, false);
  renderDowngrades(session.identity);
}
function displayError(error) {
  show('error');
  const message = error?.name === 'NotAllowedError' || error?.name === 'SecurityError'
    ? 'USB access was not granted. You can try Connect again or use the manual version check below.'
    : error?.code ? error.message : 'The connection could not be completed. Close other analyzer software, check the USB cable and permissions, then try again.';
  text('error-detail', message);
}
function setStep(step) {
  for (const [index, id] of ['step-connect', 'step-review', 'step-update'].entries()) {
    if (index === step) $(id).setAttribute('aria-current', 'step');
    else $(id).removeAttribute('aria-current');
  }
}
const messages = {
  identifying: ['Getting to know your MATCH.', 'Reading its model, hardware family and installed firmware.'],
  current: ['You’re already up to date!', 'Your MATCH is running the latest verified release for its revision. Happy measuring.'],
  newer: ['Your MATCH is ahead of this release.', 'Its version is newer than our verified release. We will not downgrade it.'],
  stale: ['Let’s get fresh release information.', 'The last successful release check is over 48 hours old or your computer clock is incorrect. Updating is disabled; check the official files or return after the next refresh.'],
  metadata: ['Connected. Release information is unavailable.', 'We can read your instrument, but cannot determine whether it is up to date. Refresh or check the official directory.'],
  available: ['A fresh update is waiting.', 'We’ll prepare the correct official firmware. Review the changes, then start when you’re ready.'],
  unvalidated: ['We found your MATCH revision 3.', 'Version checking is available. Browser flashing for this revision awaits hardware validation. Use official FlashTool for updates.'],
  validating: ['Checking every byte.', 'Verifying the complete firmware package before restarting your instrument.'],
  restarting: ['A quick change of clothes.', 'Your MATCH is restarting into its update mode. A brief USB disconnect is expected.'],
  permission: ['Reconnecting to your MATCH.', 'Your instrument is restarting for the update. We’ll reconnect automatically when browser permission is available. Keep it connected and powered.'],
  'checking-bootloader': ['Checking the update connection.', 'Confirming the firmware family and installed version before the first write.'],
  writing: ['Good things are on their way.', 'Sending firmware and checking each block. Keep power connected and this tab open.'],
  'verifying-image': ['Making sure it arrived safely.', 'Checking the installed image and intended firmware version with the bootloader.'],
  reconnecting: ['Welcome back, MATCH.', 'Waiting for the instrument to restart, then independently reading its identity, firmware version and license.'],
  success: ['Update verified. Nicely done.', 'Your instrument reconnected and confirmed its new firmware version.'],
};
function notify(event) {
  const { stage, identity, release } = event;
  if (messages[stage]) { text('status-title', messages[stage][0]); text('status-detail', messages[stage][1]); }
  if (identity) {
    text('support-pill', `MATCH · revision ${identity.revision} · ${formatVersion(identity.version)}`);
    connectedControls(true);
    text('device-reported-version', `Your MATCH reports: ${identity.version}`);
    show('releases', false);
  }
  if (stage === 'current') {
    show('review', false); renderDowngrades(identity);
  }
  if (stage === 'available') { reviewRelease(identity, release, false); renderDowngrades(identity); }
  if (stage === 'writing') {
    $('progress').value = Math.floor(event.progress * 100);
    text('progress-percent', `${Math.floor(event.progress * 100)}% transferred`);
    text('progress-title', 'Transferring firmware');
  } else if (['restarting', 'checking-bootloader', 'verifying-image', 'reconnecting'].includes(stage)) {
    text('progress-title', messages[stage][0]); $('progress').removeAttribute('value'); text('progress-percent', '');
  }
  if (stage === 'success') {
    show('progress-panel', false); show('success'); setStep(2);
    text('success-joke', celebration(navigator.language));
    text('success-calibration', event.calibrationRequired ? 'Before measuring: repeat your previous user calibrations, as required by the 1.11 change.' : 'Your feature license was checked and is unchanged.');
    image?.fill(0); image = null;
  }
  if (stage === 'error') {
    connectedControls(false);
    show('releases');
    show('progress-panel', false); displayError(event.error);
    text('status-title', event.writesStarted ? 'The update is not verified.' : 'The update did not complete.');
    text('status-detail', event.writesStarted ? 'Keep power stable. Do not retry partial blocks. See the recovery instructions below.' : event.rebooted ? 'The instrument may still be in bootloader mode. No firmware was written; use official FlashTool to return it to service if it does not restart normally.' : 'Your instrument has not been restarted or flashed. Review the message below.');
  }
}
function renderDowngrades(identity) {
  const releases = manifest ? downgradeReleases(identity, manifest) : [];
  const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Choose a version…';
  $('older-version').replaceChildren(placeholder);
  for (const release of releases) {
    const option = document.createElement('option'); option.value = release.version; option.textContent = formatVersion(release.version, release.build);
    $('older-version').append(option);
  }
  $('downgrade-options').open = false; show('downgrade-options', releases.length > 0);
}
function reviewRelease(identity, release, downgrade) {
  resetFirmware(); if (!downgrade) targetVersion = null;
  setStep(1); show('review');
  text('current-version', formatVersion(identity.version)); text('next-version', formatVersion(release.version, release.build));
  text('device-revision', `Hardware revision ${identity.revision}`);
  const changes = release.history.filter(h => {
    try { return downgrade
      ? compareVersions(h.version, release.version) > 0 && compareVersions(h.version, identity.version) <= 0
      : compareVersions(h.version, identity.version) > 0 && compareVersions(h.version, release.version) <= 0; }
    catch { return false; }
  });
  text('benefits', (downgrade ? 'Changes in newer versions that you may lose: ' : '') +
    (changes.length ? changes.map(h => `${h.version}: ${h.text}`).join(' • ') : release.notes));
  if (downgrade) {
    text('status-title', 'Review your earlier firmware.');
    text('status-detail', `You chose ${release.version} for this MATCH revision. Review the tradeoffs before installing it.`);
  }
  show('calibration-label', needsCalibration(identity.version, release.version)); $('calibration').checked = false;
  show('downgrade-label', downgrade); $('downgrade-consent').checked = false;
  show('cancel-downgrade', downgrade);
  text('update', downgrade ? `Install version ${release.version}` : 'Update my MATCH ↗');
  text('file-status', 'Firmware loads automatically when you start. No file to save or select.'); updateReady();
}
function resetFirmware() {
  ++fileGeneration; downloadController?.abort(); downloadController = null;
  image?.fill(0); image = null; $('update').disabled = true;
}
function updateReady() {
  try {
    const { state, release, downgrade } = selectRelease(session.identity, manifest, targetVersion);
    $('update').disabled = preparing || session.busy || state !== 'available' ||
      (needsCalibration(session.identity.version, release.version) && !$('calibration').checked) ||
      (downgrade && !$('downgrade-consent').checked);
  } catch { $('update').disabled = true; }
}
async function prepareFirmware() {
  if (!session?.identity || session.busy) return;
  resetFirmware(); const generation = fileGeneration;
  const controller = new AbortController(); downloadController = controller;
  const timer = setTimeout(() => controller.abort(), 60_000);
  show('error', false);
  text('file-status', 'Preparing the correct official firmware…');
  try {
    const { state, release } = selectRelease(session.identity, manifest, targetVersion);
    if (state !== 'available') throw { code: 'image', message: 'No eligible firmware is available.' };
    const valid = await downloadFirmware(release, session.identity.revision, { signal: controller.signal });
    if (generation !== fileGeneration) return;
    image = valid.bytes;
    text('file-status', `Verified official MATCH ${release.version} firmware.`); return image;
  } catch (error) {
    if (generation !== fileGeneration) return;
    text('file-status', error.code === 'image' ? 'Downloaded file rejected. No firmware sent.' : 'Automatic download unavailable. Your MATCH has not been changed.');
    displayError(error.code ? error : { code: 'download', message: 'We could not load the firmware. Check your connection and try Update again. Your MATCH has not been changed.' });
    return null;
  } finally {
    clearTimeout(timer);
    if (generation === fileGeneration) downloadController = null;
  }
}
function renderReleases() {
  $('release-rows').replaceChildren(); $('release-history').replaceChildren();
  for (const r of manifest.releases) {
    const row = document.createElement('tr');
    for (const value of [`MATCH · rev ${r.revision}`, r.version, r.publishedAt, r.notes]) {
      const cell = document.createElement('td'); cell.textContent = value; row.append(cell);
    }
    const notesLink = document.createElement('a'); notesLink.href = r.notesUrl || r.source;
    notesLink.textContent = r.notesUrl ? 'Official release notes ↗' : 'Official release directory ↗';
    row.lastElementChild.append(notesLink);
    if (!MATCH.revisions[r.revision].flashEnabled) {
      const note = document.createElement('small'); note.textContent = 'Browser flashing pending hardware validation'; row.children[1].append(note);
    }
    $('release-rows').append(row);
    const heading = document.createElement('h4'); heading.textContent = `MATCH revision ${r.revision}`;
    const list = document.createElement('ul');
    for (const h of [...r.history].reverse()) { const li = document.createElement('li'); li.textContent = `${h.version} — ${h.text}`; list.append(li); }
    if (!r.history.length) { const li = document.createElement('li'); li.textContent = 'Release notes have not been published in this revision’s latest directory.'; list.append(li); }
    $('release-history').append(heading, list);
  }
  const checked = new Date(manifest.checkedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  text('checked-at', `Official files checked ${checked} UTC. ${freshness(manifest) ? 'Automatic checks every 6 hours.' : 'Metadata is stale; updates disabled.'}`);
  text('latest-summary', `${freshness(manifest) ? 'Latest verified' : 'Last known'}: ${manifest.releases.map(r => `rev ${r.revision} → ${r.version}`).join(' · ')}`);
}
async function loadReleases() {
  try {
    const response = await fetch('./data/releases.json', { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error('metadata');
    manifest = validateManifest(await response.json()); renderReleases();
  } catch {
    manifest = null;
    text('checked-at', 'Release metadata unavailable. Latest version is unknown.');
    text('latest-summary', 'Latest release unavailable — check official files below.');
    const row = document.createElement('tr'), cell = document.createElement('td'); cell.colSpan = 4;
    const link = document.createElement('a'); link.href = 'https://rigexpert.com/files/firmware/match/'; link.textContent = 'Check official MATCH releases ↗';
    cell.append('We could not load verified release information. ', link); row.append(cell); $('release-rows').replaceChildren(row);
  }
}
async function acquireLock() {
  if (releaseLock) return;
  if (!navigator.locks) throw new Error('Web Locks unavailable');
  await new Promise((resolve, reject) => {
    navigator.locks.request('matchday-instrument', { ifAvailable: true }, lock => {
      if (!lock) { reject({ code: 'busy', message: 'Another MATCHDAY tab is using the instrument. Disconnect it there or close that tab first.' }); return; }
      return new Promise(release => { releaseLock = release; resolve(); });
    }).catch(reject);
  });
}
function unlock() { releaseLock?.(); releaseLock = null; }
function bootPermission() {
  return new Promise((resolve, reject) => {
    let pollTimer, hintTimer, choosing = false;
    const finish = (error, device) => {
      if (bootWaiter !== waiter) return;
      clearTimeout(timer); clearTimeout(pollTimer); clearTimeout(hintTimer);
      bootWaiter = null; show('boot-permission', false); $('boot-permission').disabled = false;
      error ? reject(error) : resolve(device);
    };
    const showContinue = () => {
      if (bootWaiter !== waiter || choosing) return;
      text('status-title', 'Your browser needs your permission.');
      text('status-detail', 'Your MATCH uses a different USB connection while updating. Choose Continue update, then select “RigExpert AA-Boot” in the browser window. No firmware has been written yet.');
      show('boot-permission');
    };
    const waiter = {
      choose: async () => {
        if (bootWaiter !== waiter || choosing) return;
        choosing = true; show('boot-permission', false);
        text('status-title', 'Choose your MATCH in the browser window.');
        text('status-detail', 'Select “RigExpert AA-Boot” to let the update continue. This is your MATCH’s temporary update connection.');
        try { finish(null, await transport.choose(MATCH.bootloaderId)); }
        catch (error) {
          if (!['no-device'].includes(error.code) && !['SecurityError', 'NotAllowedError'].includes(error.name)) finish(error);
          // A cancelled chooser or expired user gesture can be retried without rebooting.
        } finally { choosing = false; if (bootWaiter === waiter) showContinue(); }
      },
    };
    const poll = async () => {
      if (bootWaiter !== waiter) return;
      try {
        if (!choosing) {
          const devices = await transport.granted();
          if (bootWaiter !== waiter) return;
          if (!choosing) {
            if (devices.length > 1) throw { code: 'multiple', message: 'Connect only this MATCH. More than one RigExpert instrument is available.' };
            if (devices[0]?.productId === MATCH.bootloaderId) { finish(null, devices[0]); return; }
          }
        }
      } catch (error) { finish(error); return; }
      if (bootWaiter === waiter) pollTimer = setTimeout(poll, 200);
    };
    const timer = setTimeout(() => finish({ code: 'permission', message: 'The update connection was not approved in time. No firmware was written. See recovery guidance.' }), 120_000);
    bootWaiter = waiter;
    hintTimer = setTimeout(showContinue, 5000);
    pollTimer = setTimeout(poll, 200);
    // Reuse the deliberate Update click only while the browser says it is still active.
    if (navigator.userActivation?.isActive) void waiter.choose();
  });
}
async function connectDevice(devicePromise) {
  if (connecting || preparing || session?.busy) return;
  connecting = true; $('connect').disabled = true;
  resetFirmware(); targetVersion = null; show('downgrade-options', false);
  show('error', false); show('review', false); show('success', false);
  image?.fill(0); image = null; $('update').disabled = true; text('file-status', 'Preparing your official firmware…');
  try {
    const device = await devicePromise;
    await acquireLock();
    await session?.link?.close();
    session = new UpdateSession({ transport, manifest, notify, requestBootPermission: bootPermission });
    await session.connect(device);
  } catch (error) { displayError(error); await session?.link?.close(); session = null; unlock(); show('releases'); connectedControls(false); }
  finally { connecting = false; $('connect').disabled = !!unavailable; }
}
$('connect').addEventListener('click', () => { if (!connecting && !preparing && !session?.busy) connectDevice(transport.choose()); });
$('boot-permission').addEventListener('click', () => { void bootWaiter?.choose(); });
$('disconnect').addEventListener('click', async () => {
  if (session?.busy || preparing || connecting) return;
  await session?.link?.close(); session = null; resetFirmware(); targetVersion = null; show('downgrade-options', false); unlock();
  show('review', false); show('disconnect', false); show('success', false);
  connectedControls(false);
  show('releases');
  text('status-title', 'See you on the air.'); text('status-detail', 'The device connection is closed. You can safely unplug your MATCH.');
  text('support-pill', 'MATCH only · USB');
});
let fileGeneration = 0;
$('calibration').addEventListener('change', updateReady);
$('downgrade-consent').addEventListener('change', updateReady);
$('review-downgrade').addEventListener('click', () => {
  if (!session?.identity || session.busy || preparing || connecting || !$('older-version').value) return;
  try {
    targetVersion = $('older-version').value;
    const { release } = selectRelease(session.identity, manifest, targetVersion);
    reviewRelease(session.identity, release, true);
  } catch (error) { targetVersion = null; displayError(error); }
});
$('cancel-downgrade').addEventListener('click', () => {
  resetFirmware(); targetVersion = null; show('review', false); show('error', false); setStep(0);
  if (session?.identity && session.link) {
    const result = manifest ? assess(session.identity, manifest) : { state: 'metadata' };
    notify({ stage: result.state, identity: session.identity, release: result.release });
  }
});
$('update').addEventListener('click', async () => {
  if (preparing || session?.busy || !session?.identity) return;
  updateReady(); if ($('update').disabled) return;
  const updatingSession = session; let completed = false;
  preparing = true;
  document.body.classList.add('updating'); show('review', false); show('success', false); show('downgrade-options', false); show('progress-panel'); show('error', false); setStep(2);
  text('status-title', 'Preparing your official firmware.');
  text('status-detail', 'Loading and checking the correct release before restarting your MATCH.');
  text('progress-title', 'Loading firmware'); $('progress').removeAttribute('value'); text('progress-percent', '');
  $('connect').disabled = true; $('disconnect').disabled = true; $('update').disabled = true;
  try {
    const bytes = await prepareFirmware();
    if (!bytes || session !== updatingSession || !session.link) {
      show('progress-panel', false); show('review', !!session?.link);
      if (session?.link) { renderDowngrades(session.identity); text('status-title', 'Let’s try that download again.'); text('status-detail', 'Your MATCH has not been restarted or changed. Check the message below, then try Update again.'); }
      return;
    }
    preparing = false;
    await session.update(bytes, { deliberate: true, calibrationAccepted: $('calibration').checked, targetVersion, downgradeAccepted: $('downgrade-consent').checked });
    completed = true;
  } catch { /* The session supplies the stage-specific recovery message. */ }
  finally {
    preparing = false; document.body.classList.remove('updating'); $('connect').disabled = !!unavailable; $('disconnect').disabled = false;
    show('boot-permission', false); image?.fill(0); image = null;
    if (!session?.link) unlock();
    if (completed) refreshChoices();
    updateReady();
  }
});
$('manual-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    if (!manifest || !freshness(manifest)) { text('manual-result', 'Current release information is unavailable or stale. Check the official directory; we cannot say you are up to date.'); return; }
    const revision = $('manual-revision').value;
    if (!revision) { text('manual-result', 'Connect your MATCH to identify its revision, or ask RigExpert. Different revisions use different firmware.'); return; }
    const release = manifest.releases.find(r => r.revision === revision), installed = $('manual-version').value.trim();
    const comparison = compareVersions(installed, release.version);
    text('manual-result', sameRelease(installed, release.version) ? 'You’re already up to date! Enjoy your MATCH.' : comparison > 0 ? 'Your installed version is newer. Do not downgrade.' : `Firmware ${release.version} is available for revision ${revision}. ${needsCalibration(installed, release.version) ? 'Repeat user calibration after crossing version 1.11.' : release.notes}`);
  } catch { text('manual-result', 'Enter the version exactly as shown, for example 1.11.0a. An unknown version does not mean up to date.'); }
});
$('motion').addEventListener('click', () => {
  const paused = document.body.classList.toggle('paused'); $('motion').setAttribute('aria-pressed', String(paused));
  text('motion', paused ? 'Resume background motion' : 'Pause background motion');
});
window.addEventListener('beforeunload', event => { if (session?.busy || preparing) { event.preventDefault(); event.returnValue = ''; } });
if (transport) {
  navigator.hid.addEventListener('connect', event => {
    if (event.device.productId === MATCH.applicationId && !session?.busy && !preparing && !connecting && !session?.link) connectDevice(Promise.resolve(event.device));
  });
  navigator.hid.addEventListener('disconnect', event => {
    if (session?.link?.device === event.device && !session.busy) {
      session.link.close(); session.link = null; resetFirmware(); targetVersion = null; show('downgrade-options', false); unlock();
      show('review', false); show('disconnect', false);
      connectedControls(false);
      show('releases');
      text('status-title', 'Your MATCH stepped out.'); text('status-detail', 'Reconnect and switch it on. We’ll check it again automatically if permission is still available.');
    }
  });
}
await loadReleases();
if (session) {
  session.manifest = manifest;
  if (session.identity && session.link && manifest && !session.busy) {
    const result = assess(session.identity, manifest);
    notify({ stage: result.state, identity: session.identity, release: result.release });
  }
}
if (transport && !unavailable) {
  try {
    const devices = await transport.granted();
    if (devices.length === 1 && devices[0].productId === MATCH.applicationId && !session && !connecting) await connectDevice(Promise.resolve(devices[0]));
  } catch { /* A manual connection remains available. */ }
}
