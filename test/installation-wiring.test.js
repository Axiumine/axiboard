// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation put together from the app's own locators (src/main/app/installation-wiring.ts), asked as a
// page and as a paired phone ask. The programs are scripts of the test, named by the variables that name one to the app;
// the agents' are never run: they are turned off here, and what runs them is in installation-parts.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createInstallation, partsDeps } = require(paths.file('src/main/app/installation-wiring'));
const { createRemoteApi } = require(paths.file('src/main/remote-api'));

const { appPageEvent } = require('../testing/app-page-event');

const PAGE = appPageEvent();
const GLAB_HOSTS = JSON.stringify({ hosts: [{ host: 'gitlab.com', state: 'ok', token_source: 'keyring' }] });
/** What each program of the test answers, by the variable that names it to the app. */
const PROGRAMS = {
  AXIBOARD_GH: 'case "$1" in auth) echo "Logged in to github.com account ottavia";; *) echo "gh version 2.94.0";; esac',
  AXIBOARD_GLAB: `case "$1" in auth) echo '${GLAB_HOSTS}';; *) echo "glab 1.80.1";; esac`,
  AXIBOARD_CBM: 'echo "codebase-memory-mcp 99.0.0"',
  AXIBOARD_HC: 'echo "herdr-core 99.0.0"',
  AXIBOARD_GIT_MQ: 'echo "git-mq 0.4.0"',
};
/** An address of this computer where nothing listens: the tests ask no Ollama of who runs them. */
const NO_OLLAMA = '127.0.0.1:9';

/** A folder for the test, with its programs, and what main.ts hands to the wiring. */
function setUp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-installation-'));
  const before = Object.fromEntries([...Object.keys(PROGRAMS), 'OLLAMA_HOST'].map((name) => [name, process.env[name]]));
  process.env.OLLAMA_HOST = NO_OLLAMA;
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  for (const [name, script] of Object.entries(PROGRAMS)) {
    process.env[name] = path.join(dir, name);
    fs.writeFileSync(process.env[name], `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }
  const handlers = {};
  const shown = [];
  const deps = {
    wrappers: {
      guardedEvent:
        (fn) =>
        async (...args) =>
          fn(...args),
    },
    shell: {
      showItemInFolder: (file) => {
        shown.push(file);
      },
    },
    log: { warn: () => {}, transports: { file: { getFile: () => ({ path: '/logs/main.log' }) } } },
    getSetting: () => null,
    isCliEnabled: () => false,
    effectiveShellProfileId: () => 'auto',
    cleanPtyEnv: {},
    dataDir: dir,
    userDataDir: dir,
    terminalEngine: () => ({ engine: 'hc' }),
    phoneAccess: () => ({ enabled: true, running: true, port: 47210, paired: 1, error: null }),
    configuredCbm: () => null,
    speech: { atRest: () => ({ engines: [{ id: 'one', name: 'One', state: 'missing', totalBytes: 1e9, error: null }], used: 'one' }) },
    systemPreferences: { getMediaAccessStatus: (kind) => (kind === 'microphone' ? 'granted' : 'denied') },
  };
  return {
    deps,
    handlers,
    shown,
    ipcMain: {
      handle: (channel, fn) => {
        handlers[channel] = fn;
      },
    },
  };
}

test('a page and a phone get the same answers, made with the programs the app uses', { skip: process.platform === 'win32' }, async (t) => {
  const { deps, handlers, shown, ipcMain } = setUp(t);
  createInstallation(ipcMain, deps);
  const parts = await handlers['get-installation-parts'](PAGE);
  const rows = await Promise.all(parts.map(({ id }) => handlers['check-installation-part'](PAGE, id)));
  const ofVoice = rows.filter(({ id }) => ['dictation', 'microphone', 'ollama', 'screen'].includes(id));
  assert.deepEqual(
    ofVoice.map(({ state }) => state === 'fix'),
    [false, false, false, false],
    'nobody uses the voice here',
  );
  assert.deepEqual(Object.fromEntries(rows.filter((row) => !ofVoice.includes(row)).map(({ id, state, version }) => [id, [state, version].join(' ').trim()])), {
    claude: 'optional',
    codex: 'optional',
    opencode: 'optional',
    gh: 'ok 2.94.0',
    glab: 'ok 1.80.1',
    cbm: 'ok 99.0.0',
    'herdr-core': 'ok 99.0.0',
    'git-mq': 'ok 0.4.0',
    'phone-access': 'ok',
    'data-folder': 'ok',
  });
  assert.deepEqual(await handlers['check-installation-part'](PAGE, 'nothing'), { error: 'There is no such part.' });
  await handlers['show-log'](PAGE);
  assert.deepEqual(shown, ['/logs/main.log']);

  const phone = createRemoteApi({ getHandler: (channel) => handlers[channel] && { fn: handlers[channel] } });
  assert.deepEqual((await phone.call('get-installation-parts', [])).result, parts);
  assert.deepEqual(
    (await phone.call('check-installation-part', ['git-mq'])).result,
    rows.find(({ id }) => id === 'git-mq'),
  );
  assert.match((await phone.call('check-installation-part', [])).error, /Wrong parameter 1/);
  assert.ok(phone.capabilities().includes('check-installation-part'));
  assert.ok(!phone.capabilities().includes('show-log'), 'its folder is shown at the computer');
  assert.deepEqual((await phone.call('read-computer-log', [])).result, { text: '', from: 0 }, 'the log itself is read');
});

test("no page but the app's own may ask, and only a page has the log shown", { skip: process.platform === 'win32' }, async (t) => {
  const { deps, handlers, shown, ipcMain } = setUp(t);
  createInstallation(ipcMain, deps);
  const refused = { error: 'Only a page of Axiboard may ask this.' };
  for (const event of [appPageEvent({ url: 'https://example.com/' }), appPageEvent({ type: 'webview' }), appPageEvent({ parent: {} })]) {
    for (const channel of ['get-installation-parts', 'check-installation-part', 'show-log']) assert.deepEqual(await handlers[channel](event, 'gh'), refused, channel);
  }
  assert.deepEqual(await handlers['show-log'](null), refused);
  assert.deepEqual(shown, []);
});

test('of the voice and the screen it takes the settings, the engines, the library and the program as the app has them', async (t) => {
  const { deps } = setUp(t);
  const made = (global = null, changes = {}) => partsDeps({ ...deps, getSetting: () => global, ...changes });
  assert.deepEqual(made().choices(), { engine: '', isAlwaysListening: false, model: 'qwen3.5:4b-q4_K_M', isModelChosen: false });
  assert.deepEqual(made({ voiceEngine: 'one', voiceAlwaysListening: true, voiceModel: 'mine' }).choices(), { engine: 'one', isAlwaysListening: true, model: 'mine', isModelChosen: true });
  assert.equal(made().speechAtRest().used, 'one');
  assert.equal(made().microphoneAccess(), 'granted');
  assert.ok(made().freeSpeechBytes() > 0);
  assert.equal(typeof made().hasSpeechLibrary(), 'boolean');
  const turnedOn = (global, execPath = 'axiboard-test') => made(global, { here: { platform: 'freebsd', execPath } }).screen.turnedOn();
  assert.deepEqual(
    [turnedOn(), turnedOn({ agentsSeeScreen: true }), turnedOn({ axiboardUsesScreen: true })],
    [
      { looks: false, acts: false },
      { looks: true, acts: false },
      { looks: false, acts: true },
    ],
  );
  assert.deepEqual(turnedOn({ axiboardUsesScreen: true }, 'axiboard'), { looks: false, acts: false }, 'where nobody tried them it needs nothing for them');
  assert.deepEqual([made().screen.isThere(), made().screen.isForThisMac()], [false, false], 'no program is beside Node');
  const asked = [];
  const run =
    (answer) =>
    async (...args) => {
      asked.push(args);
      return answer();
    };
  assert.equal(await made(null, { runProgram: run(() => ({})) }).screen.isWhole(), true);
  assert.equal(
    await made(null, {
      runProgram: run(() => {
        throw new Error('a sealed resource is missing or invalid');
      }),
    }).screen.isWhole(),
    false,
  );
  assert.deepEqual(asked[0].slice(0, 2).flat().slice(0, 3), ['/usr/bin/codesign', '--verify', '--strict']);
});

test('what it takes from the settings and from the app', (t) => {
  const { deps } = setUp(t);
  const made = (changes) => partsDeps({ ...deps, ...changes });
  assert.deepEqual(made({}).engine(), { isWanted: true, isRunning: true, hasFailed: false });
  const failed = { getSetting: () => ({ terminalEngine: 'inside' }), terminalEngine: () => ({ engine: 'inside', reason: 'herdr-core could not start: no' }) };
  assert.deepEqual(made(failed).engine(), { isWanted: false, isRunning: false, hasFailed: true });
  const { path: file, isWsl } = made({}).shell();
  assert.deepEqual([typeof file, isWsl], ['string', false]);
  for (const cli of ['claude', 'codex', 'opencode']) {
    const found = made({}).find(cli);
    assert.ok(found === null || path.basename(found).startsWith(cli), cli);
  }
  assert.deepEqual(
    [deps.dataDir, path.join(deps.dataDir, 'gone')].map((file) => made({}).exists(file)),
    [true, false],
  );
  assert.equal(made({}).locateGitMq(), process.env.AXIBOARD_GIT_MQ);
  assert.equal(made({}).bundledGitMq(), null, 'the tests run no packed app');
  assert.equal(made({}).isServer, false, 'no server has asked for a data folder here');
});
