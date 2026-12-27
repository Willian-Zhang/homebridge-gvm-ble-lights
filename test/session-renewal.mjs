/**
 * Runs the whole platform against noble's real JS layer on fake bindings that
 * imitate the macOS ones: after an adapter reset their cached peripherals are
 * stale and connects are never answered again. Only new bindings help.
 *
 * Run with `npm test` (builds first), no light and no Bluetooth needed.
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { BleLights } from '../dist/platform.js';

const Noble = createRequire(import.meta.url)('@stoprocent/noble/lib/noble.js');

// the renewal is specific to the macOS bindings
Object.defineProperty(process, 'platform', { value: 'darwin' });

const ID = 'aabbccddeeff00112233445566778899';
const OTHER_ID = '99887766554433221100ffeeddccbbaa';
const CHAR_UUID = '000102030405060708090a0b0c0d2b10';
const TIMEOUT = 50;

class FakeBindings extends EventEmitter {
  stopped = false;
  advertising = [ID];
  /** ids whose connects are never answered */
  stale = new Set();

  later(...args) {
    setImmediate(() => {
      if (!this.stopped) {
        this.emit(...args);
      }
    });
  }

  start() { this.later('stateChange', 'poweredOn'); }
  stop() { this.stopped = true; }
  startScanning() {
    this.later('scanStart', false);
    for (const id of this.advertising) {
      this.later('discover', id, 'unknown', 'unknown', true, { localName: 'BT_LED' }, -50, true);
    }
  }
  stopScanning() { this.later('scanStop'); }
  connect(id) {
    if (!this.stale.has(id)) {
      this.later('connect', id, null);
    }
  }
  cancelConnect() {}
  disconnect(id) { this.later('disconnect', id, 'local'); }
  discoverServices(id) { this.later('servicesDiscover', id, ['fff0']); }
  discoverCharacteristics(id, service) {
    this.later('characteristicsDiscover', id, service, [{ uuid: CHAR_UUID, properties: ['notify', 'writeWithoutResponse'] }]);
  }
  notify(id, service, char, on) { this.later('notify', id, service, char, on); }
  write(id, service, char) { this.later('write', id, service, char); }
}

function stub() {
  const service = new Proxy({}, { get: () => () => service });
  return service;
}

function launch(prepare = () => {}) {
  const sessions = [];
  const logged = [];
  class TestPlatform extends BleLights {
    createNoble() {
      const bindings = new FakeBindings();
      prepare(bindings, sessions.length);
      sessions.push(bindings);
      return new Noble(bindings);
    }
  }
  const record = (...args) => logged.push(args.join(' '));
  const api = new EventEmitter();
  api.hap = { Service: {}, Characteristic: {}, uuid: { generate: (id) => id }, HAPStatus: {} };
  api.registerPlatformAccessories = () => {};
  api.platformAccessory = class {
    context = {};
    constructor(name, uuid) {
      this.displayName = name;
      this.UUID = uuid;
    }
    getService() { return stub(); }
    addService() { return stub(); }
  };
  const log = { debug: record, info: record, warn: record, error: record, success: record };
  const platform = new TestPlatform(log, { timeout: TIMEOUT, pollInterval: 60_000 }, api);
  api.emit('didFinishLaunching');
  return { platform, sessions, logged, api };
}

async function until(condition, what) {
  const deadline = Date.now() + 3_000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, `timed out waiting until ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const connected = (platform, id = ID) => platform.handlers.get(id)?.isConnected() === true;

{
  const { platform, sessions, api } = launch();
  await until(() => connected(platform), 'the light is connected');
  assert.equal(sessions.length, 1, 'a normal start must not renew anything');

  const [first] = sessions;
  first.stale.add(ID);
  first.emit('stateChange', 'resetting');
  assert.equal(sessions.length, 1, 'nothing to renew before the adapter is back');
  first.emit('stateChange', 'poweredOn');
  await until(() => connected(platform), 'the light is connected again');
  assert.equal(sessions.length, 2);
  assert.ok(first.stopped, 'the old session was left running');
  api.emit('shutdown');
  console.log('ok - an adapter reset replaces the native session, and the light reconnects');
}

{
  const { platform, sessions, api } = launch((bindings, index) => {
    if (index === 0) {
      bindings.stale.add(ID);
    }
  });
  await until(() => connected(platform), 'the light is connected');
  assert.equal(sessions.length, 2);
  api.emit('shutdown');
  console.log('ok - connects timing out on an advertising light replace the session, too');
}

{
  const { platform, sessions, logged, api } = launch((bindings) => bindings.stale.add(ID));
  const gaveUp = () => logged.filter((line) => line.startsWith('Could not connect')).length;
  await until(() => gaveUp() === 2, 'the second session failed as well');
  await platform.restartScanning();
  await until(() => gaveUp() === 3, 'the third round failed');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sessions.length, 2, 'renewed again right away');
  api.emit('shutdown');
  console.log('ok - an unreachable light does not replace the session over and over');
}

{
  const { platform, sessions, logged, api } = launch((bindings) => {
    bindings.advertising = [OTHER_ID, ID];
    bindings.stale.add(ID);
  });
  await until(() => logged.some((line) => line.startsWith(`Could not connect to ${ID}`)), 'connecting failed');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sessions.length, 1);
  assert.ok(connected(platform, OTHER_ID));
  api.emit('shutdown');
  console.log('ok - a working connection to another light is not sacrificed');
}

console.log('\nall checks passed');
