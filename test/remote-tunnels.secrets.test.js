// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tokens of the tunnels (src/main/remote-tunnels.ts) in the app's secret box: an agent starts when its token has been opened and the
// app goes on meanwhile, a token sealed in another mode is sealed again once it has been read, and one that cannot be read stays as it was.
const srcPaths = require('../testing/paths');
const { fakeSecrets } = require('../testing/fake-secrets');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createRemoteTunnels } = require(srcPaths.file('remote-tunnels'));

const settle = () => new Promise((resolve) => setImmediate(resolve));
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

function setup({ box = fakeSecrets(), stored = null } = {}) {
  const settings = new Map(stored ? [['remoteTunnels', JSON.stringify(stored)]] : []);
  const children = [];
  const warns = [];
  const spawn = (bin, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.env = options.env;
    child.kill = () => {
      setImmediate(() => child.emit('exit', null, 'SIGTERM'));
    };
    children.push(child);
    return child;
  };
  const tunnels = createRemoteTunnels({
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
    secrets: box.secrets,
    spawn,
    fetch: async () => {
      throw new Error('no network in this test');
    },
    log: { info() {}, warn: (line) => warns.push(line), error() {} },
    port: () => 47100,
    configDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ax-tunnels-secrets-')),
    findBinary: (name) => `/opt/bin/${name}`,
    restartDelaysMs: [5],
  });
  const config = () => JSON.parse(settings.get('remoteTunnels'));
  return { tunnels, children, warns, config, box };
}

/** A box whose open waits for the test: the keychain's question that stays open. */
function slowBox() {
  const box = fakeSecrets();
  let release = () => {};
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const open = box.box.open;
  box.box.open = async (stored) => {
    await held;
    return open(stored);
  };
  return { ...box, release, held };
}

test('a tunnel starts when its token has been opened: start() returns at once, and nothing is spawned while the keychain asks', async () => {
  const slow = slowBox();
  const { tunnels, children } = setup({ box: slow, stored: { ngrok: { domain: null, token: 'enc(authtoken)' } } });
  tunnels.start();
  await settle();
  assert.equal(children.length, 0);
  assert.equal(tunnels.status().ngrok.running, false);
  tunnels.start();
  slow.release();
  await settle();
  assert.equal(children.length, 1, 'a second start while it waits does not start a second agent');
  assert.equal(children[0].env.NGROK_AUTHTOKEN, 'authtoken');
  tunnels.stop();
});

test('access turned off while the token is being opened starts nothing, and turned off and on again starts one agent', async () => {
  const slow = slowBox();
  const { tunnels, children } = setup({ box: slow, stored: { ngrok: { domain: null, token: 'enc(authtoken)' } } });
  tunnels.start();
  await settle();
  tunnels.stop();
  slow.release();
  await settle();
  assert.equal(children.length, 0);
  const again = slowBox();
  const second = setup({ box: again, stored: { ngrok: { domain: null, token: 'enc(authtoken)' } } });
  second.tunnels.start();
  await settle();
  second.tunnels.stop();
  second.tunnels.start();
  again.release();
  await settle();
  assert.equal(second.children.length, 1);
  second.tunnels.stop();
});

test('a token refused after access was turned off says nothing: the tunnel is off, not failed', async () => {
  const slow = slowBox();
  slow.box.open = async (stored) => {
    await slow.held;
    throw new Error(`refused ${stored}`);
  };
  const { tunnels, children } = setup({ box: slow, stored: { ngrok: { domain: null, token: 'enc(authtoken)' } } });
  tunnels.start();
  await settle();
  tunnels.stop();
  slow.release();
  await tick();
  assert.equal(children.length, 0);
  assert.deepEqual([tunnels.status().ngrok.running, tunnels.status().ngrok.error], [false, null]);
});

test('a token that cannot be read says so in the status, in words, is left as it was and is not tried again in a loop', async () => {
  const failing = fakeSecrets({ failOpen: new Error('The keychain refused.') });
  const stored = { cloudflare: { hostname: 'ax.example.com', accountId: 'a', zoneId: 'z', tunnelId: 't', port: 47100, token: 'old(cf-token)' } };
  const { tunnels, children, config } = setup({ box: failing, stored });
  tunnels.start();
  await settle();
  await tick();
  assert.equal(children.length, 0);
  assert.equal(tunnels.status().cloudflare.running, false);
  assert.equal(tunnels.status().cloudflare.error, 'The Cloudflare token could not be read (The keychain refused.). Allow the keychain when it asks, or set the tunnel up again.');
  assert.equal(config().cloudflare.token, 'old(cf-token)');
  assert.equal(failing.opened.length, 1);
  tunnels.stop();
  const ngrok = setup({ box: failing, stored: { ngrok: { domain: null, token: 'old(t)' } } });
  ngrok.tunnels.start();
  await settle();
  assert.match(ngrok.tunnels.status().ngrok.error, /^The ngrok token could not be read \(The keychain refused\.\)/);
  ngrok.tunnels.stop();
});

test('a token sealed in another mode is read, the agent runs with it, and it is sealed again in the mode of the build', async () => {
  const box = fakeSecrets({ reseal: true });
  const stored = { ngrok: { domain: 'ax.example.dev', token: 'old(authtoken)' } };
  const { tunnels, children, config } = setup({ box, stored });
  tunnels.start();
  await settle();
  await settle();
  assert.equal(children[0].env.NGROK_AUTHTOKEN, 'authtoken');
  assert.deepEqual(config().ngrok, { domain: 'ax.example.dev', token: 'enc(authtoken)' });
  tunnels.stop();
});

test('a token that is sealed again changes nothing if it was replaced meanwhile, or access went off, and a failure to seal leaves it and says so', async () => {
  const stored = { ngrok: { domain: null, token: 'old(first)' } };
  const slowSeal = fakeSecrets({ reseal: true });
  let finish = () => {};
  const sealed = new Promise((resolve) => {
    finish = resolve;
  });
  const seal = slowSeal.box.seal;
  let sealing = 0;
  slowSeal.box.seal = async (plain) => {
    sealing += 1;
    if (sealing === 1) await sealed;
    return seal(plain);
  };
  const replaced = setup({ box: slowSeal, stored });
  replaced.tunnels.start();
  await settle();
  await replaced.tunnels.setupNgrok({ authtoken: 'second' });
  finish();
  await settle();
  assert.deepEqual(replaced.config().ngrok, { domain: null, token: 'enc(second)' }, 'the newer token is the one kept');
  replaced.tunnels.stop();

  const off = fakeSecrets({ reseal: true });
  let go = () => {};
  const gate = new Promise((resolve) => {
    go = resolve;
  });
  const offSeal = off.box.seal;
  off.box.seal = async (plain) => {
    await gate;
    return offSeal(plain);
  };
  const stopped = setup({ box: off, stored });
  stopped.tunnels.start();
  await settle();
  stopped.tunnels.stop();
  go();
  await settle();
  assert.equal(stopped.config().ngrok.token, 'old(first)', 'access is off: nothing is written');

  const failing = setup({ box: fakeSecrets({ reseal: true, failSeal: new Error('keychain locked') }), stored });
  failing.tunnels.start();
  await settle();
  await settle();
  assert.equal(failing.children.length, 1, 'the agent runs all the same');
  assert.equal(failing.config().ngrok.token, 'old(first)');
  assert.deepEqual(failing.warns, ['[tunnel] the ngrok token could not be sealed again: keychain locked']);
  failing.tunnels.stop();
});

test('a token is sealed by the box when a tunnel is set up, and a box that cannot seal makes the setup fail in words', async () => {
  const { tunnels, config } = setup();
  await tunnels.setupNgrok({ authtoken: 'secret-authtoken' });
  assert.equal(config().ngrok.token, 'enc(secret-authtoken)');
  const broken = setup({ box: fakeSecrets({ failSeal: new Error("The keychain did not keep this app's key (locked).") }) });
  await assert.rejects(broken.tunnels.setupNgrok({ authtoken: 'x' }), /did not keep this app's key/);
});
