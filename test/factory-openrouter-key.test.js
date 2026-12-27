// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// factory/openrouter-key.ts: the OpenRouter key kept encrypted with the system keychain, through the asynchronous safeStorage,
// so that the app goes on while the keychain asks its question.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { systemSecrets } = require('../testing/system-secrets');
const { fakeSecurity } = require('../testing/fake-security');

const { createOpenRouterKey } = require(srcPaths.file('factory/openrouter-key'));

const KEY = 'sk-or-v1-KEYSTORE-SENTINEL-0123456789';
const OTHER = 'sk-or-v1-KEYSTORE-OTHER-0123456789';
const SETTING = 'factoryOpenrouterKey';
const sealed = (text) => Buffer.from(`enc:${text}`);
const sealedSetting = (text) => sealed(text).toString('base64');

/** A gate a test opens by hand: the keychain question that stays open until the test answers it. */
function gate() {
  let open;
  const opened = new Promise((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

/** A fake async safeStorage: "encryption" is reversible text; `hold` makes every encryption wait for the test. */
function fakeStorage({ available = true, hold = null, fail = null, decryptFail = null, reEncrypt = false, empty = false, holdDecrypt = null } = {}) {
  const calls = [];
  return {
    calls,
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (text) => {
      calls.push(['encrypt', text]);
      if (hold !== null) await hold.opened;
      if (fail !== null) throw fail;
      return sealed(text);
    },
    decryptStringAsync: async (data) => {
      calls.push(['decrypt']);
      if (holdDecrypt !== null) await holdDecrypt.opened;
      if (decryptFail !== null) throw decryptFail;
      const result = empty ? '' : data.toString().slice(4);
      return { result, shouldReEncrypt: reEncrypt };
    },
  };
}

function setup({ storage = fakeStorage(), settings = {}, storageThrows = false, setThrows = false } = {}) {
  const store = { ...settings };
  const warnings = [];
  const clock = { t: 1_000 };
  const key = createOpenRouterKey({
    getSetting: (name) => store[name],
    setSetting: (name, value) => {
      if (setThrows) throw new Error('database closed');
      store[name] = value;
    },
    secrets: systemSecrets(() => {
      if (storageThrows) throw new Error('no electron here');
      return storage;
    }),
    log: { warn: (...args) => warnings.push(args.join(' ')) },
    now: () => clock.t,
  });
  return { key, store, warnings, clock, storage };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('a key is saved encrypted and read back; Forget removes it', async () => {
  const { key, store } = setup();
  assert.equal(key.saved(), false);
  assert.equal(await key.read(), null);
  assert.deepEqual(await key.set(`  ${KEY}\n`), { ok: true });
  assert.equal(key.saved(), true);
  assert.ok(!JSON.stringify(store).includes(KEY));
  assert.equal(Buffer.from(store[SETTING], 'base64').toString(), `enc:${KEY}`);
  assert.equal(await key.read(), KEY);
  assert.deepEqual(await key.set(null), { ok: true });
  assert.equal(store[SETTING], null);
  assert.equal(key.saved(), false);
  assert.equal(await key.read(), null);
});

test('a key that is not one is refused before the keychain is asked', async () => {
  const { key, store, storage } = setup();
  for (const bad of ['', '   ', 'short', 'has space in it 0123456789', `${KEY}\nsecond`, 'é'.repeat(20), 'x'.repeat(301)]) {
    assert.deepEqual(await key.set(bad), { error: 'That is not an OpenRouter key: write it in full, 16 to 300 characters with no spaces.' }, bad);
  }
  assert.equal(store[SETTING], undefined);
  assert.deepEqual(storage.calls, []);
});

test('a computer that cannot keep the key encrypted refuses it in words, with nothing saved', async () => {
  const { key, store } = setup({ storage: fakeStorage({ available: false }) });
  assert.deepEqual(await key.set(KEY), { error: 'This computer cannot keep the key encrypted, so it is not saved.' });
  assert.equal(store[SETTING], undefined);
});

test('a refusal or a failure of the keychain is said in plain words, the key is not saved and is not in the log', async () => {
  const refused = setup({ storage: fakeStorage({ fail: new Error(`denied for ${KEY}`) }) });
  assert.deepEqual(await refused.key.set(KEY), { error: 'The key was not saved: the system keychain refused or failed. Try again and allow access when it asks.' });
  assert.equal(refused.store[SETTING], undefined);
  assert.equal(refused.warnings.length, 1);
  assert.ok(!refused.warnings[0].includes(KEY));
  const text = setup({ storage: fakeStorage({ fail: 'locked' }) });
  assert.deepEqual(await text.key.set(KEY), { error: 'The key was not saved: the system keychain refused or failed. Try again and allow access when it asks.' });
  assert.deepEqual(text.warnings, ['The OpenRouter key could not be saved: locked']);
  const broken = setup({ storageThrows: true });
  assert.match((await broken.key.set(KEY)).error, /^The key was not saved: /);
  const closed = setup({ setThrows: true });
  assert.match((await closed.key.set(KEY)).error, /^The key was not saved: /);
  assert.equal(await closed.key.read(), null);
});

test('the answer of a save comes later, while the keychain asks, and nothing is saved before it', async () => {
  const hold = gate();
  const { key, store } = setup({ storage: fakeStorage({ hold }) });
  let answer = null;
  const pending = key.set(KEY).then((value) => {
    answer = value;
  });
  await flush();
  assert.equal(answer, null);
  assert.equal(store[SETTING], undefined);
  assert.equal(key.saved(), false);
  hold.open();
  await pending;
  assert.deepEqual(answer, { ok: true });
  assert.equal(key.saved(), true);
});

test('two saves at once: the last one stays, the first says it was replaced', async () => {
  const hold = gate();
  const { key, store } = setup({ storage: fakeStorage({ hold }) });
  const first = key.set(KEY);
  const second = key.set(OTHER);
  hold.open();
  assert.deepEqual(await first, { error: 'A newer save or Forget came first, so this key was not saved.' });
  assert.deepEqual(await second, { ok: true });
  assert.equal(Buffer.from(store[SETTING], 'base64').toString(), `enc:${OTHER}`);
  assert.equal(await key.read(), OTHER);
});

test('Forget while a save waits: the key that was waiting is never saved', async () => {
  const hold = gate();
  const { key, store } = setup({ storage: fakeStorage({ hold }), settings: { [SETTING]: sealedSetting(OTHER) } });
  const saving = key.set(KEY);
  await flush();
  assert.deepEqual(await key.set(null), { ok: true });
  hold.open();
  assert.deepEqual(await saving, { error: 'A newer save or Forget came first, so this key was not saved.' });
  assert.equal(store[SETTING], null);
  assert.equal(key.saved(), false);
});

test('a bad key typed while a good save waits does not cancel it', async () => {
  const hold = gate();
  const { key } = setup({ storage: fakeStorage({ hold }) });
  const saving = key.set(KEY);
  await key.set('short');
  hold.open();
  assert.deepEqual(await saving, { ok: true });
});

test('quitting while the keychain asks: nothing is written afterwards', async () => {
  const hold = gate();
  const { key, store } = setup({ storage: fakeStorage({ hold }) });
  const saving = key.set(KEY);
  await flush();
  key.stop();
  hold.open();
  assert.deepEqual(await saving, { error: 'The app was closing, so the key was not saved.' });
  assert.equal(store[SETTING], undefined);
});

test('a key saved by the earlier build (the synchronous format) is read; the answer is kept, and asked once at a time', async () => {
  const { key, storage } = setup({ settings: { [SETTING]: sealedSetting(KEY) } });
  const [a, b] = await Promise.all([key.read(), key.read()]);
  assert.deepEqual([a, b], [KEY, KEY]);
  assert.equal(await key.read(), KEY);
  assert.equal(storage.calls.filter(([name]) => name === 'decrypt').length, 1);
});

test('a saved key that cannot be read counts as no key, is not asked again for a while, and the log says why without the key', async () => {
  const { key, warnings, clock, storage } = setup({
    storage: fakeStorage({ decryptFail: new Error('keychain locked') }),
    settings: { [SETTING]: sealedSetting(KEY) },
  });
  assert.equal(key.saved(), true);
  assert.equal(await key.read(), null);
  assert.equal(key.unreadable(), true);
  assert.deepEqual(warnings, ['The OpenRouter key could not be decrypted: keychain locked']);
  assert.equal(await key.read(), null);
  assert.equal(storage.calls.length, 1);
  clock.t += 6 * 60 * 1000;
  assert.equal(await key.read(), null);
  assert.equal(storage.calls.length, 2);
  assert.deepEqual(await key.set(KEY), { ok: true });
  assert.equal(key.unreadable(), false);
});

test('nothing saved, something that is not text and an empty answer are no key', async () => {
  const none = setup();
  assert.equal(none.key.unreadable(), false);
  const odd = setup({ settings: { [SETTING]: 42 } });
  assert.equal(odd.key.saved(), false);
  assert.equal(await odd.key.read(), null);
  const empty = setup({ storage: fakeStorage({ empty: true }), settings: { [SETTING]: sealedSetting('x') } });
  assert.equal(await empty.key.read(), null);
  assert.equal(empty.key.unreadable(), true);
});

test('a key that the keychain says to seal again is sealed again, and the key keeps working when that fails', async () => {
  const again = setup({ storage: fakeStorage({ reEncrypt: true }), settings: { [SETTING]: sealedSetting(KEY) } });
  assert.equal(await again.key.read(), KEY);
  await flush();
  assert.equal(Buffer.from(again.store[SETTING], 'base64').toString(), `enc:${KEY}`);
  assert.deepEqual(again.warnings, []);
  const moved = setup({ storage: fakeStorage({ reEncrypt: true }), settings: { [SETTING]: sealedSetting(KEY) } });
  const reading = moved.key.read();
  moved.store[SETTING] = sealedSetting(OTHER);
  assert.equal(await reading, KEY);
  await flush();
  assert.equal(moved.store[SETTING], sealedSetting(OTHER), 'a key saved meanwhile is not overwritten');
  const failing = setup({ storage: fakeStorage({ reEncrypt: true, fail: new Error('no') }), settings: { [SETTING]: sealedSetting(KEY) } });
  assert.equal(await failing.key.read(), KEY);
  await flush();
  assert.equal(failing.store[SETTING], sealedSetting(KEY));
  assert.equal(failing.warnings.length, 1);
  const quit = setup({ storage: fakeStorage({ reEncrypt: true }), settings: { [SETTING]: sealedSetting(KEY) } });
  const quitReading = quit.key.read();
  quit.key.stop();
  assert.equal(await quitReading, KEY);
  await flush();
  assert.equal(quit.store[SETTING], sealedSetting(KEY));
});

test('a read that finishes after a save or a Forget keeps nothing: the next read does not ask the keychain twice, and a forgotten key is not held in memory', async () => {
  const hold = gate();
  const saving = setup({ storage: fakeStorage({ holdDecrypt: hold }), settings: { [SETTING]: sealedSetting(KEY) } });
  const stale = saving.key.read();
  await flush();
  assert.deepEqual(await saving.key.set(OTHER), { ok: true });
  hold.open();
  assert.equal(await stale, KEY, 'the read that was asked before answers what it was asked');
  await flush();
  assert.equal(await saving.key.read(), OTHER);
  assert.deepEqual(
    saving.storage.calls.map(([name]) => name),
    ['decrypt', 'encrypt'],
    'the saved key is the one in memory: no second question',
  );

  const forgetHold = gate();
  const forgetting = setup({ storage: fakeStorage({ holdDecrypt: forgetHold, reEncrypt: true }), settings: { [SETTING]: sealedSetting(KEY) } });
  const late = forgetting.key.read();
  await flush();
  assert.deepEqual(await forgetting.key.set(null), { ok: true });
  forgetHold.open();
  assert.equal(await late, KEY);
  await flush();
  assert.equal(forgetting.key.saved(), false);
  assert.equal(await forgetting.key.read(), null);
  assert.equal(forgetting.key.unreadable(), false);
  assert.equal(forgetting.store[SETTING], null, 'a key that was forgotten is not sealed again');
  assert.deepEqual(forgetting.storage.calls, [['decrypt']]);
});

/** The key store over a real secret box in the mode of a build: on a Mac, a build made here ('tool') or a release build ('system'). */
function setupBuild({ releaseBuild, settings = {}, security = fakeSecurity(), storage = fakeStorage() }) {
  const { createSecretBoxFor } = require(srcPaths.file('secret-box'));
  const store = { ...settings };
  const warnings = [];
  const box = createSecretBoxFor({ service: 'Probe secret key', dataDir: undefined, releaseBuild, platform: 'darwin', safeStorage: () => storage, run: security.run });
  const key = createOpenRouterKey({
    getSetting: (name) => store[name],
    setSetting: (name, value) => {
      store[name] = value;
    },
    secrets: () => box,
    log: { warn: (...args) => warnings.push(args.join(' ')) },
    now: () => 1_000,
  });
  return { key, store, warnings, security, storage };
}

test('a build made on a Mac keeps the key with its own key: the system keychain is never asked to save it', async () => {
  const { key, store, storage } = setupBuild({ releaseBuild: false });
  assert.deepEqual(await key.set(KEY), { ok: true });
  assert.match(store[SETTING], /^tool1:/);
  assert.ok(!store[SETTING].includes(KEY));
  assert.deepEqual(storage.calls, []);
  assert.equal(await key.read(), KEY);
});

test('a key saved by safeStorage is read by a build made on a Mac, and sealed again with its own key, once the read went well', async () => {
  const { key, store, storage } = setupBuild({ releaseBuild: false, settings: { [SETTING]: sealedSetting(KEY) } });
  assert.equal(await key.read(), KEY);
  await flush();
  assert.match(store[SETTING], /^tool1:/);
  assert.equal(await key.read(), KEY);
  assert.deepEqual(
    storage.calls.map(([name]) => name),
    ['decrypt'],
  );
});

test('a key sealed by a build made here is read by a release build, and sealed again with safeStorage', async () => {
  const security = fakeSecurity();
  const made = setupBuild({ releaseBuild: false, security });
  await made.key.set(KEY);
  const release = setupBuild({ releaseBuild: true, security, settings: { [SETTING]: made.store[SETTING] } });
  assert.equal(await release.key.read(), KEY);
  await flush();
  assert.equal(release.store[SETTING], sealedSetting(KEY));
});

test('a key that cannot be read in the mode that sealed it is left as it was, and the log says why in words', async () => {
  const made = setupBuild({ releaseBuild: false });
  await made.key.set(KEY);
  const lost = setupBuild({ releaseBuild: false, settings: { [SETTING]: made.store[SETTING] } });
  assert.equal(await lost.key.read(), null);
  assert.equal(lost.key.unreadable(), true);
  assert.equal(lost.store[SETTING], made.store[SETTING]);
  assert.match(lost.warnings[0], /^The OpenRouter key could not be decrypted: This app's key is not in the keychain any more/);
  const refused = setupBuild({ releaseBuild: false, storage: fakeStorage({ decryptFail: new Error('The user refused') }), settings: { [SETTING]: sealedSetting(KEY) } });
  assert.equal(await refused.key.read(), null);
  assert.equal(refused.store[SETTING], sealedSetting(KEY));
  assert.deepEqual(refused.warnings, ['The OpenRouter key could not be decrypted: The user refused']);
});
