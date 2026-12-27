// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/opencode-tools.ts that test/opencode-tools.test.js leaves out: a launch script that cannot be
// written, a database that cannot be read for the instructions of a session, and a service too old to take the tools
// when the script was not used. The service, the host, the launch preparation and the timers are fakes.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createOpencodeTools, instructionsFor, NEED_VERSION, NOT_STARTED, STOP_DEADLINE_MS } = require(srcPaths.file('opencode-tools'));

const HOME = '/Users/demo';
const APP = '/Users/demo/app';
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};

const timers = { now: () => 0, setTimeout: (fn) => ({ fn }), clearTimeout() {} };

/** A session as open-terminal keeps it. */
const liveSession = (extra = {}) => ({ projectPath: APP, runtime: 'opencode', exited: false, pty: { relabel() {} }, ...extra });

function makeTools(t, { support = 'yes', texts = { has: () => false, set() {} }, agentSessions = true } = {}) {
  const dataDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-tools-cov-')));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const events = [];
  const errors = [];
  const sessions = new Map();
  const log = { info() {}, warn() {}, debug() {}, error: (...args) => errors.push(args.map(String).join(' ')) };
  const tools = createOpencodeTools({
    dataDir,
    home: HOME,
    env: {},
    platform: 'darwin',
    timers,
    log,
    hasRegistration: () => true,
    texts,
    harness: () => ({ parentSessionId: () => null, sessionFolder: () => APP }),
    handleRpc: async () => null,
    checkCaller: (id) => ({ ok: true, callerId: id }),
    settingsFor: () => ({ agentSessions }),
    sessions,
    emit: (...event) => events.push(event),
    realpath: (folder) => folder,
    makeService: ({ stateHome }) => ({
      stateHome,
      discover: async () => ({ ok: true, id: 'svc', version: '2.4.3' }),
      supportsClientMcp: async () => support,
      request: async () => ({ status: 204, body: null }),
    }),
    makeHost: ({ name }) => ({
      retain: (folder) => folder,
      release() {},
      ready: async () => support === 'yes',
      serverName: () => name,
      close() {},
    }),
    makeGraph: () => ({ ensure: async () => 'added', release() {}, remove: async () => true, close() {} }),
    prepare: () => new Promise(() => {}),
  });
  return { tools, dataDir, events, errors, sessions };
}

const planOf = (made, options = {}) => made.tools.plan({ launchId: 'ses_new', projectPath: APP, isNew: true, options, shell: '/bin/zsh' });

test('the names of the module: the tools text carries the name of the server, and a stop waits a few seconds', () => {
  assert.match(instructionsFor('axiboard_ab12cd'), /tools\.axiboard_ab12cd; otherwise their names start with axiboard_ab12cd_\.$/);
  assert.equal(typeof STOP_DEADLINE_MS, 'number');
});

test('a launch script that cannot be written: an optional start goes on without it, a required one does not start', (t) => {
  const made = makeTools(t);
  fs.writeFileSync(path.join(made.dataDir, 'opencode-launch'), 'a file where the folder goes');
  const optional = planOf(made);
  assert.deepEqual([optional.tools, optional.script, optional.launchFolder], [true, null, null]);
  assert.match(made.errors.at(-1), /the launch script could not be written/);
  assert.deepEqual(planOf(made, { opencodeModel: 'p/m' }), { error: NOT_STARTED });
  assert.equal(made.errors.length, 2);
});

test('a database that cannot be read for the instructions of a resumed session is logged, and the session starts without taking them away', async (t) => {
  const made = makeTools(t, {
    agentSessions: false,
    texts: {
      has: () => {
        throw new Error('database is locked');
      },
      set() {},
    },
  });
  const plan = made.tools.plan({ launchId: 'ses_old', projectPath: APP, isNew: false, options: {}, shell: '/opt/none/fish', graph: null });
  assert.equal(plan.script, null);
  const session = liveSession();
  made.tools.started('ses_old', session, plan);
  await settle();
  assert.match(made.errors[0], /could not read which sessions have the instructions/);
});

test('without the script, a service that is too old for the tools is said so, once', async (t) => {
  const made = makeTools(t, { support: 'no' });
  const plan = made.tools.plan({ launchId: 'ses_old', projectPath: APP, isNew: false, options: {}, shell: '/opt/none/fish' });
  const session = liveSession();
  made.sessions.set('ses_old', session);
  made.tools.started('ses_old', session, plan);
  await settle();
  assert.deepEqual(made.events, [['terminal-notification', 'ses_old', NEED_VERSION, null]]);
});
