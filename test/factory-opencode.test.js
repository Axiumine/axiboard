// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app/factory-opencode.ts: OpenCode as a provider of the factory's judges, put together: the key kept encrypted, the model list,
// the status of this computer and the runner.
const srcPaths = require('../testing/paths');
const { systemSecrets } = require('../testing/system-secrets');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createOpenCodeService, probeVersion } = require(srcPaths.file('app/factory-opencode'));

const KEY = 'sk-or-v1-SERVICE-SENTINEL-0123456789';
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'openrouter-models.json'), 'utf8'));
const line = (object) => `${JSON.stringify(object)}\n`;
const ANSWER = line({ type: 'step_start', part: {} }) + line({ type: 'text', part: { text: '{"decision":"ACCEPT"}' } }) + line({ type: 'step_finish', part: { reason: 'stop', cost: 0.5, tokens: { input: 1, output: 1 } } });
const SCHEMA = JSON.stringify({ type: 'object', properties: { decision: { type: 'string' } }, required: ['decision'] });

/** A fake async safeStorage: "encryption" is reversible text, so a test can see what was stored. */
function fakeStorage({ available = true, broken = false } = {}) {
  return {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (text) => Buffer.from(`enc:${[...text].reverse().join('')}`),
    decryptStringAsync: async (data) => {
      if (broken) throw new Error('keychain locked');
      return { result: [...data.toString().slice(4)].reverse().join(''), shouldReEncrypt: false };
    },
  };
}

function setup({ storage = fakeStorage(), settings = {}, fetchAnswers = [], binaries = { opencode: '/opt/bin/opencode' }, version = async () => '2.4.3', shell, onLimit, offered = () => true, env = { PATH: '/usr/bin:/bin', GH_TOKEN: 'x' } } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-opencode-'));
  const store = { ...settings };
  const warnings = [];
  const shellCalls = [];
  const fetchCalls = [];
  const logs = [];
  const service = createOpenCodeService({
    dataDir,
    offered,
    getSetting: (key) => store[key],
    setSetting: (key, value) => {
      store[key] = value;
    },
    secrets: systemSecrets(() => storage),
    fetch: async (url, init) => {
      fetchCalls.push({ url, init });
      return fetchAnswers[Math.min(fetchCalls.length, fetchAnswers.length) - 1] ?? { ok: false, status: 500, json: async () => ({}) };
    },
    runShell:
      shell ??
      (async (spec) => {
        shellCalls.push(spec);
        spec.onStdout(ANSWER);
        return { code: 0, stdout: ANSWER, stderr: '', timedOut: false, cancelled: false };
      }),
    findBinary: (name, { pathEnv }) => {
      shellCalls.push({ found: name, pathEnv });
      return binaries[name] ?? null;
    },
    env,
    home: '/home/u',
    now: () => new Date(Date.parse('2026-12-18T12:00:00Z')),
    newId: () => '12345678-1234-1234-1234-123456789abc',
    appendLog: (file, text) => logs.push([file, text]),
    log: { warn: (...args) => warnings.push(args.join(' ')) },
    ...(version === null ? {} : { version }),
    ...(onLimit === undefined ? {} : { onLimit }),
  });
  return { service, store, warnings, shellCalls, fetchCalls, logs, dataDir, cleanup: () => fs.rmSync(dataDir, { recursive: true, force: true }) };
}

test('the key is saved encrypted, never as text; null forgets it', async () => {
  const { service, store, cleanup } = setup();
  try {
    assert.equal(service.status().openrouterKey, false);
    assert.deepEqual(await service.setKey(`  ${KEY}\n`), { ok: true });
    const saved = store.factoryOpenrouterKey;
    assert.equal(typeof saved, 'string');
    assert.ok(!JSON.stringify(store).includes(KEY));
    assert.equal(Buffer.from(saved, 'base64').toString().startsWith('enc:'), true);
    assert.equal(service.status().openrouterKey, true);
    assert.deepEqual(await service.setKey(null), { ok: true });
    assert.equal(store.factoryOpenrouterKey, null);
    assert.equal(service.status().openrouterKey, false);
  } finally {
    cleanup();
  }
});

test('a key that is not one is refused, and so is one that cannot be encrypted; nothing is saved', async () => {
  const { service, store, cleanup } = setup();
  try {
    assert.deepEqual(await service.setKey('short'), { error: 'That is not an OpenRouter key: write it in full, 16 to 300 characters with no spaces.' });
    assert.equal(store.factoryOpenrouterKey, undefined);
  } finally {
    cleanup();
  }
  const plain = setup({ storage: fakeStorage({ available: false }) });
  try {
    assert.deepEqual(await plain.service.setKey(KEY), { error: 'This computer cannot keep the key encrypted, so it is not saved.' });
    assert.equal(plain.store.factoryOpenrouterKey, undefined);
  } finally {
    plain.cleanup();
  }
});

test('the status says a key is saved without decrypting it; one that cannot be decrypted (another keychain) is told by the first run, in words', async () => {
  const saved = Buffer.from('enc:x').toString('base64');
  const { service, warnings, shellCalls, cleanup } = setup({ storage: fakeStorage({ broken: true }), settings: { factoryOpenrouterKey: saved } });
  try {
    assert.equal(service.status().openrouterKey, true);
    assert.equal('openrouterKeyUnreadable' in service.status(), false, 'before a read has failed nothing says the key is unreadable');
    assert.deepEqual(warnings, [], 'the status did not touch the keychain');
    const result = await service.runner({
      provider: 'opencode',
      mode: 'judge',
      cwd: '/nowhere',
      prompt: 'p',
      model: 'openrouter/z-ai/glm-5.3:free',
      jsonSchema: SCHEMA,
      maxBudgetUsd: 2,
      addDirs: [],
      env: {},
      launch: null,
      timeoutMs: 1000,
    });
    assert.equal(result.ok, false);
    assert.equal(result.errorKind, 'auth');
    assert.match(result.error, /^The saved OpenRouter key cannot be read on this computer/);
    assert.deepEqual(warnings, ['The OpenRouter key could not be decrypted: keychain locked']);
    assert.equal(
      shellCalls.some((call) => call.cli === 'opencode'),
      false,
    );
    assert.equal(service.status().openrouterKeyUnreadable, true, 'once a read has failed, the status says the saved key cannot be read');
    assert.equal(service.status().openrouterKey, true);
  } finally {
    cleanup();
  }
  const odd = setup({ settings: { factoryOpenrouterKey: 42 } });
  try {
    assert.equal(odd.service.status().openrouterKey, false);
  } finally {
    odd.cleanup();
  }
});

test('quitting while a key waits for the keychain: the service stops it, nothing is saved', async () => {
  let open;
  const waiting = new Promise((resolve) => {
    open = resolve;
  });
  const storage = {
    ...fakeStorage(),
    encryptStringAsync: async (text) => {
      await waiting;
      return Buffer.from(text);
    },
  };
  const { service, store, cleanup } = setup({ storage });
  try {
    const saving = service.setKey(KEY);
    service.stop();
    open();
    assert.deepEqual(await saving, { error: 'The app was closing, so the key was not saved.' });
    assert.equal(store.factoryOpenrouterKey, undefined);
  } finally {
    cleanup();
  }
});

test('the model list is read from OpenRouter and kept in the data folder, without the key', async () => {
  const { service, fetchCalls, dataDir, cleanup } = setup({ fetchAnswers: [{ ok: true, status: 200, json: async () => FIXTURE }] });
  try {
    await service.setKey(KEY);
    const got = await service.models({});
    assert.equal(got.stale, false);
    assert.ok(got.models.some((model) => model.id === 'z-ai/glm-5.3:free'));
    assert.equal(fetchCalls[0].url, 'https://openrouter.ai/api/v1/models');
    assert.ok(!JSON.stringify(fetchCalls[0]).includes(KEY));
    assert.ok(fs.existsSync(path.join(dataDir, 'factory', 'openrouter-models.json')));
  } finally {
    cleanup();
  }
});

test('the status: not there, or there with its version, which fills in after the first call and is asked once in ten minutes', async () => {
  const none = setup({ binaries: {} });
  try {
    assert.deepEqual(none.service.status(), { opencode: { available: false, version: null }, openrouterKey: false });
  } finally {
    none.cleanup();
  }
  let asked = 0;
  const { service, shellCalls, cleanup } = setup({
    version: async (binary, env) => {
      asked += 1;
      assert.equal(binary, '/opt/bin/opencode');
      assert.equal(env.PATH, '/usr/bin:/bin');
      return '2.4.3';
    },
  });
  try {
    assert.deepEqual(service.status(), { opencode: { available: true, version: null }, openrouterKey: false });
    service.status();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(service.status().opencode, { available: true, version: '2.4.3' });
    assert.equal(asked, 1);
    assert.ok(shellCalls[0].pathEnv.split(path.delimiter).includes('/home/u/.opencode/bin'));
    assert.ok(shellCalls[0].pathEnv.startsWith('/usr/bin:/bin'));
  } finally {
    cleanup();
  }
});

test('a version that cannot be read is no version; a failing probe does not break the status; no PATH still looks in the install folders', async () => {
  const failing = setup({
    version: async () => {
      throw new Error('boom');
    },
  });
  try {
    failing.service.status();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(failing.service.status().opencode, { available: true, version: null });
  } finally {
    failing.cleanup();
  }
  const unknown = setup({ version: async () => null });
  try {
    unknown.service.status();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unknown.service.status().opencode, { available: true, version: null });
  } finally {
    unknown.cleanup();
  }
});

test('without a PATH the install folders are still looked in, and the real probe is used when none is handed in', async () => {
  const { service, shellCalls, cleanup } = setup({ env: {}, version: null });
  try {
    service.status();
    assert.ok(!shellCalls[0].pathEnv.startsWith(path.delimiter));
    assert.equal(shellCalls[0].pathEnv.split(path.delimiter)[0], '/home/u/.opencode/bin');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(service.status().opencode, { available: true, version: null });
  } finally {
    cleanup();
  }
});

test('probeVersion reads the first x.y.z a program prints for --version, and null when it fails or prints none', async () => {
  assert.match((await probeVersion(process.execPath, process.env)) ?? '', /^\d+\.\d+\.\d+$/);
  assert.equal(await probeVersion('/definitely/not/here', process.env), null);
  const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'factory-version-')), 'v.sh');
  fs.writeFileSync(script, '#!/bin/sh\necho "no number here"\n', { mode: 0o755 });
  try {
    assert.equal(await probeVersion(script, process.env), null);
  } finally {
    fs.rmSync(path.dirname(script), { recursive: true, force: true });
  }
});

test('the runner: a judge stage runs through the shell with the saved key in the environment of the run alone, and its scratch folder is removed', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-judge-'));
  const { service, shellCalls, logs, cleanup } = setup();
  try {
    await service.setKey(KEY);
    const result = await service.runner({
      provider: 'opencode',
      mode: 'judge',
      cwd: folder,
      prompt: 'p',
      model: 'openrouter/z-ai/glm-5.3:free',
      jsonSchema: SCHEMA,
      maxBudgetUsd: 2,
      addDirs: [],
      env: { PATH: '/bin' },
      launch: null,
      timeoutMs: 1000,
      logFile: '/log/x.log',
    });
    assert.equal(result.ok, true);
    assert.equal(result.provider, 'opencode');
    assert.equal(result.costUsd, 0.5);
    const run = shellCalls.find((call) => call.cli === 'opencode');
    assert.equal(run.binary, '/opt/bin/opencode');
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up value of a test
    assert.equal(run.env.OPENROUTER_API_KEY, KEY);
    assert.match(run.args.join(' '), /--session ses_12345678123412341234123456/);
    assert.ok(!run.env.OPENCODE_CONFIG_CONTENT.includes(KEY));
    assert.ok(!fs.existsSync(path.dirname(run.env.OPENCODE_DB)));
    assert.equal(logs.length, 1);
  } finally {
    cleanup();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the runner without OpenCode on the PATH uses its name; a limit the provider announces reaches the app', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-judge-'));
  const heard = [];
  const limited = line({ type: 'error', error: { type: 'provider.free-limit', status: 429, message: 'limit', retryAfterMs: 1000 } });
  const { service, shellCalls, cleanup } = setup({
    binaries: {},
    onLimit: (info) => heard.push(info),
    shell: async (spec) => {
      shellCalls.push(spec);
      spec.onStdout(limited);
      return { code: 1, stdout: limited, stderr: '', timedOut: false, cancelled: false };
    },
  });
  try {
    await service.setKey(KEY);
    const result = await service.runner({
      provider: 'opencode',
      mode: 'judge',
      cwd: folder,
      prompt: 'p',
      model: 'openrouter/z-ai/glm-5.3:free',
      jsonSchema: SCHEMA,
      maxBudgetUsd: 2,
      addDirs: [],
      env: {},
      launch: null,
      timeoutMs: 1000,
    });
    assert.equal(result.errorKind, 'quota');
    assert.deepEqual(heard, [{ kind: 'quota', retryAfterMs: 1000 }]);
    assert.equal(shellCalls.find((call) => call.cli === 'opencode').binary, 'opencode');
  } finally {
    cleanup();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the quota: the saved key is asked what is left, and only OpenCode is paused', async () => {
  const key = { ok: true, status: 200, json: async () => ({ data: { limit_remaining: 0 } }) };
  const { service, fetchCalls, cleanup } = setup({ fetchAnswers: [key] });
  try {
    assert.equal(await service.pause(false), null);
    await service.setKey(KEY);
    assert.equal((await service.pause(false)).reason, 'The OpenRouter key has reached its spending limit.');
    assert.equal(fetchCalls[0].init.headers.authorization, `Bearer ${KEY}`);
  } finally {
    cleanup();
  }
});

test('while no project offers OpenCode nothing of it runs: no program is looked for or probed, no key is read, no request leaves, and no key is saved', async () => {
  let on = false;
  const probes = [];
  const { service, store, shellCalls, fetchCalls, cleanup } = setup({
    offered: () => on,
    settings: { factoryOpenrouterKey: Buffer.from('enc:x').toString('base64') },
    version: async (binary) => {
      probes.push(binary);
      return '2.4.3';
    },
    fetchAnswers: [{ ok: true, status: 200, json: async () => ({ data: FIXTURE.data, total_count: FIXTURE.data.length }) }],
  });
  try {
    assert.deepEqual(service.status(), { opencode: { available: false, version: null }, openrouterKey: false });
    assert.deepEqual(await service.models({}), { error: 'OpenCode is not offered in any project.' });
    assert.deepEqual(await service.pause(true), null);
    assert.deepEqual(await service.setKey(KEY), { error: 'OpenCode is not offered in any project.' });
    assert.equal(store.factoryOpenrouterKey, Buffer.from('enc:x').toString('base64'));
    assert.deepEqual(await service.setKey(null), { ok: true }, 'a saved key can always be forgotten');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual([probes, shellCalls, fetchCalls], [[], [], []]);
    on = true;
    assert.equal(service.status().opencode.available, true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(probes, ['/opt/bin/opencode']);
    assert.ok('models' in (await service.models({})));
  } finally {
    cleanup();
  }
});
