// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// secret-box.ts: a secret sealed in the mode of the build (the system's safeStorage, or a key of the app kept with /usr/bin/security),
// and read in the mode that sealed it.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fakeSecurity } = require('../testing/fake-security');

const { createSecretBox, createSecretBoxFor, isReleaseBuild, secretModeFor } = require(srcPaths.file('secret-box'));

// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a made-up value that the tests look for, not a secret
const SECRET = 'cf-token-SENTINEL-0123456789';
const sealedBySystem = (text) => Buffer.from(`enc:${text}`);

/** A fake safeStorage: "encryption" is reversible text, so a test can see what was stored. */
function fakeStorage({ available = true, reEncrypt = false, fail = null } = {}) {
  const calls = [];
  return {
    calls,
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (text) => {
      calls.push('encrypt');
      if (fail) throw fail;
      return sealedBySystem(text);
    },
    decryptStringAsync: async (data) => {
      calls.push('decrypt');
      if (fail) throw fail;
      return { result: data.toString().slice(4), shouldReEncrypt: reEncrypt };
    },
  };
}

function boxOf({ platform = 'darwin', releaseBuild = false, security = fakeSecurity(), storage = fakeStorage(), dataDir = undefined, defaultDataDir = undefined } = {}) {
  const box = createSecretBoxFor({ service: 'Probe secret key', dataDir, defaultDataDir, releaseBuild, platform, safeStorage: () => storage, run: security.run });
  return { box, security, storage };
}

test("the mode is the build's: system for a release build and on a computer that is not a Mac, tool for any other build on a Mac", () => {
  const modes = [
    ['darwin', false, 'tool'],
    ['darwin', true, 'system'],
    ['win32', false, 'system'],
    ['win32', true, 'system'],
    ['linux', false, 'system'],
    ['linux', true, 'system'],
  ];
  for (const [platform, release, mode] of modes) {
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- the name of a function that picks a mode, not a secret
    assert.equal(secretModeFor(platform, release), mode);
  }
});

test('a release build is a constant written when the bundle is built: from the source, and with the variable set, it is not', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, '__AXIBOARD_RELEASE_BUILD__');
  const hadVariable = process.env.AXIBOARD_RELEASE_BUILD;
  try {
    process.env.AXIBOARD_RELEASE_BUILD = '1';
    assert.equal(isReleaseBuild(), false);
    globalThis.__AXIBOARD_RELEASE_BUILD__ = false;
    assert.equal(isReleaseBuild(), false);
    globalThis.__AXIBOARD_RELEASE_BUILD__ = true;
    delete process.env.AXIBOARD_RELEASE_BUILD;
    assert.equal(isReleaseBuild(), true);
  } finally {
    if (had) Object.defineProperty(globalThis, '__AXIBOARD_RELEASE_BUILD__', had);
    else delete globalThis.__AXIBOARD_RELEASE_BUILD__;
    if (hadVariable === undefined) delete process.env.AXIBOARD_RELEASE_BUILD;
    else process.env.AXIBOARD_RELEASE_BUILD = hadVariable;
  }
});

test('a build made on a Mac seals with its own key: a prefix, the secret nowhere in the text, a fresh nonce each time, and the system keychain never asked', async () => {
  const { box, security, storage } = boxOf();
  assert.equal(box.mode, 'tool');
  assert.equal(await box.available(), true);
  const first = await box.seal(SECRET);
  const second = await box.seal(SECRET);
  assert.match(first, /^tool1:[A-Za-z0-9+/]+=*$/);
  assert.notEqual(first, second);
  for (const value of [first, second]) {
    assert.ok(!value.includes(SECRET));
    assert.ok(!Buffer.from(value.slice(6), 'base64').includes(SECRET));
    assert.deepEqual(await box.open(value), { plain: SECRET, reseal: false });
  }
  assert.equal(security.entries.size, 1);
  assert.deepEqual(storage.calls, []);
  assert.equal((await box.open(await box.seal(''))).plain, '');
  assert.equal((await box.open(await box.seal('é€🔒'))).plain, 'é€🔒');
});

test('a build the release workflow made, and any build on Windows or Linux, seals with safeStorage, in the bytes earlier versions wrote', async () => {
  for (const options of [{ releaseBuild: true }, { platform: 'win32' }, { platform: 'linux', releaseBuild: true }]) {
    const { box, security } = boxOf(options);
    assert.equal(box.mode, 'system');
    const value = await box.seal(SECRET);
    assert.equal(value, sealedBySystem(SECRET).toString('base64'));
    assert.deepEqual(await box.open(value), { plain: SECRET, reseal: false });
    assert.equal(security.calls.length, 0, 'the keychain tool is not used');
  }
});

test('what safeStorage sealed is read by a build in tool mode and sealed again; what the tool sealed is read by a release build and sealed again', async () => {
  const security = fakeSecurity();
  const storage = fakeStorage();
  const dev = boxOf({ security, storage }).box;
  const release = boxOf({ security, storage, releaseBuild: true }).box;
  const old = sealedBySystem(SECRET).toString('base64');
  assert.deepEqual(await dev.open(old), { plain: SECRET, reseal: true });
  const mine = await dev.seal(SECRET);
  assert.deepEqual(await release.open(mine), { plain: SECRET, reseal: true });
  assert.deepEqual(await release.open(await release.seal(SECRET)), { plain: SECRET, reseal: false });
});

test('safeStorage can ask for a value to be sealed again, in system mode', async () => {
  const { box } = boxOf({ releaseBuild: true, storage: fakeStorage({ reEncrypt: true }) });
  assert.deepEqual(await box.open(sealedBySystem(SECRET).toString('base64')), { plain: SECRET, reseal: true });
});

test('a value that cannot be read throws, in words, and nothing is made to read it', async () => {
  const { box, security } = boxOf();
  const value = await box.seal(SECRET);
  const bytes = Buffer.from(value.slice(6), 'base64');
  const flip = (at) => `tool1:${Buffer.from(bytes.map((byte, index) => (index === at ? byte ^ 1 : byte))).toString('base64')}`;
  for (const bad of [flip(0), flip(14), flip(bytes.length - 1), `tool1:${bytes.subarray(0, 20).toString('base64')}`, 'tool1:', 'tool1:@@@']) {
    await assert.rejects(box.open(bad), /does not open with this app's key/, bad);
  }
  const other = boxOf({ dataDir: '/tmp/probe-other' });
  await other.box.seal('x');
  await assert.rejects(other.box.open(value), /does not open with this app's key/);
  const empty = boxOf();
  await assert.rejects(empty.box.open(value), /not in the keychain any more/);
  assert.equal(empty.security.entries.size, 0);
  assert.equal(security.entries.size, 1);
  await assert.rejects(boxOf({ storage: fakeStorage({ fail: new Error('keychain denied') }) }).box.open(sealedBySystem(SECRET).toString('base64')), /keychain denied/);
  await assert.rejects(boxOf({ security: fakeSecurity({ failFind: true }) }).box.seal(SECRET), /did not give this app's key/);
});

test('a computer with no key of this kind says so for a value the tool sealed, and cannot seal in tool mode', async () => {
  const { box } = boxOf({ platform: 'linux' });
  await assert.rejects(box.open('tool1:AAAA'), /sealed with the key of a Mac/);
  const none = createSecretBox({ mode: 'tool', safeStorage: () => fakeStorage(), toolKey: null, random: () => Buffer.alloc(12) });
  assert.equal(await none.available(), false);
  await assert.rejects(none.seal(SECRET), /sealed with the key of a Mac/);
});

test('a computer says whether it can keep a secret: the tool mode on a Mac always, the system mode as safeStorage says', async () => {
  assert.equal(await boxOf({ storage: fakeStorage({ available: false }) }).box.available(), true);
  assert.equal(await boxOf({ releaseBuild: true, storage: fakeStorage({ available: false }) }).box.available(), false);
  assert.equal(await boxOf({ platform: 'win32' }).box.available(), true);
});

test('the installed app and each other data folder have a key of their own', async () => {
  const security = fakeSecurity();
  const installed = boxOf({ security }).box;
  const dev = boxOf({ security, dataDir: '/tmp/probe-dev' }).box;
  const test = boxOf({ security, dataDir: '/tmp/probe-test' }).box;
  const values = [await installed.seal('a'), await dev.seal('b'), await test.seal('c')];
  assert.equal(security.entries.size, 3);
  assert.equal(new Set(security.entries.values()).size, 3);
  assert.equal((await installed.open(values[0])).plain, 'a');
  await assert.rejects(dev.open(values[0]));
  await assert.rejects(installed.open(values[1]));
  assert.equal((await dev.open(values[1])).plain, 'b');
});

test('the real keychain is the one used when no tool is given, and safeStorage is got only when it is needed', async () => {
  let got = 0;
  const box = createSecretBoxFor({
    service: 'Probe',
    dataDir: undefined,
    releaseBuild: true,
    platform: 'linux',
    safeStorage: () => {
      got += 1;
      return fakeStorage();
    },
  });
  assert.equal(got, 0);
  await box.seal(SECRET);
  assert.equal(got, 1);
});

test('the variable that names the default data folder reads the key of the installed app', async () => {
  const security = fakeSecurity();
  const sealed = await boxOf({ security }).box.seal('a');
  const named = boxOf({ security, dataDir: '/tmp/probe-home/.data', defaultDataDir: '/tmp/probe-home/.data' }).box;
  assert.equal((await named.open(sealed)).plain, 'a');
  assert.equal(security.entries.size, 1);
});
