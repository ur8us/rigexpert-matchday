import { assess, fail, needsCalibration, sameRelease, selectRelease, versionParts, MATCH } from './domain.js';
import { validateImage, transferFirmware } from './firmware.js';

export class UpdateSession {
  constructor({ transport, manifest, notify = () => {}, requestBootPermission }) {
    this.transport = transport; this.manifest = manifest;
    this.notify = notify; this.requestBootPermission = requestBootPermission;
    this.busy = false; this.writesStarted = false; this.link = null;
  }
  emit(stage, detail = {}) { this.stage = stage; this.notify({ stage, ...detail }); }
  async connect(device) {
    if (this.busy) fail('busy', 'An update is already in progress.');
    await this.link?.close();
    this.link = null; this.identity = null;
    this.emit('identifying');
    const all = await this.transport.granted();
    if (all.length > 1) fail('multiple', 'Connect only one RigExpert instrument before checking or updating.');
    this.link = await this.transport.open(device);
    try { this.identity = await this.link.identity(); }
    catch (error) { await this.link.close(); this.link = null; throw error; }
    const result = this.manifest ? assess(this.identity, this.manifest) : { state: 'metadata' };
    this.emit(result.state, { identity: this.identity, release: result.release });
    return result;
  }
  async update(buffer, { deliberate = false, calibrationAccepted = false, targetVersion = null, downgradeAccepted = false } = {}) {
    if (this.busy) fail('busy', 'An update is already in progress.');
    if (!deliberate || !this.identity || !this.link) fail('consent', 'Connect and review the update before starting.');
    this.busy = true; this.writesStarted = false;
    let rebooted = false;
    try {
      const current = await this.link.identity();
      if (current.serial !== this.identity.serial || current.revision !== this.identity.revision || current.version !== this.identity.version)
        fail('changed', 'The connected instrument changed. Check it again before updating.');
      const { state, release, downgrade } = selectRelease(current, this.manifest, targetVersion);
      if (state !== 'available') fail('ineligible', 'A newer, verified update is not available for this device.');
      if (downgrade && !downgradeAccepted) fail('consent', 'Confirm the downgrade and possible loss of features before installing an earlier version.');
      if (needsCalibration(current.version, release.version) && !calibrationAccepted)
        fail('calibration', 'Confirm that you will repeat user calibration after this update.');
      this.emit('validating');
      const image = await validateImage(buffer, release, current.revision);
      const all = await this.transport.granted();
      if (all.length !== 1 || all[0].productId !== MATCH.applicationId)
        fail('multiple', 'Connect only this MATCH. Disconnect other RigExpert instruments before updating.');
      this.emit('restarting');
      await this.link.rebootToBootloader(); rebooted = true;
      await this.link.close(); this.link = null;
      this.link = await this.transport.waitFor(MATCH.bootloaderId, 2500);
      if (!this.link) {
        this.emit('permission');
        // A new HID identity needs a new, explicit browser permission gesture.
        const device = await this.requestBootPermission();
        if (device.productId !== MATCH.bootloaderId) fail('boot-identity', 'Select the MATCH bootloader to continue.');
        const devices = await this.transport.granted();
        if (devices.length !== 1) fail('multiple', 'Only one instrument may be connected during an update.');
        this.link = await this.transport.open(device);
      }
      this.emit('checking-bootloader');
      const boot = await this.link.bootIdentity();
      const previous = versionParts(current.version);
      if (boot.magic !== release.magic || boot.version[0] !== previous[0] || boot.version[1] !== previous[1])
        fail('boot-identity', 'Bootloader identity does not match the reviewed MATCH. No firmware was written.');
      this.writesStarted = true;
      this.emit('writing', { progress: 0 });
      await transferFirmware(this.link, image.payload, progress => this.emit('writing', { progress }));
      this.emit('verifying-image');
      const installed = await this.link.bootIdentity();
      const expected = versionParts(release.version);
      if (installed.magic !== release.magic || installed.version[0] !== expected[0] || installed.version[1] !== expected[1] || installed.version[2] !== release.build)
        fail('verification', 'The bootloader did not confirm the intended firmware. The update is not verified.');
      this.emit('reconnecting');
      await this.link.start();
      await this.link.close(); this.link = null;
      this.link = await this.transport.waitFor(MATCH.applicationId, 20_000);
      if (!this.link) fail('verification', 'Firmware was transferred, but the instrument has not reconnected. Success is not yet verified. Reconnect it and check the version.');
      const after = await this.link.identity();
      if (after.serial !== current.serial || after.revision !== current.revision || !sameRelease(after.version, release.version) || after.license !== current.license)
        fail('verification', 'The final identity, version or license check did not match. The update is not verified. Use the recovery guidance.');
      this.identity = after;
      this.emit('success', { identity: after, release, calibrationRequired: needsCalibration(current.version, release.version) });
      return after;
    } catch (error) {
      this.emit('error', { error, rebooted, writesStarted: this.writesStarted });
      await this.link?.close(); this.link = null;
      throw error;
    } finally { this.busy = false; }
  }
}
