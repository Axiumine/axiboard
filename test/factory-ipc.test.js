// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory tab's handlers (src/main/factory/ipc.ts): what a page may ask, how each argument is checked, and what
// reaches the engine.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');

const { registerFactory } = require(paths.file('src/main/factory/ipc'));

const WRONG_ACTION = { error: 'This is not an action of the factory.' };
const NO_PROJECT = { error: 'There is no such project.' };

function setup() {
  const calls = [];
  const rec =
    (name, answer) =>
    (...args) => {
      calls.push([name, ...args]);
      return typeof answer === 'function' ? answer(...args) : answer;
    };
  const engine = {
    state: rec('state', (id) => ({ projectId: id })),
    workItems: rec('workItems', async () => [{ key: 'todo:1' }]),
    enqueue: rec('enqueue', async () => ({ ok: true, jobs: ['001-a'] })),
    act: rec('act', async () => ({ ok: true })),
    pause: rec('pause'),
    stopAll: rec('stopAll'),
    setMark: rec('setMark'),
    consent: rec('consent', () => ({ ok: true })),
    saveSettings: rec('saveSettings', (id, patch) => ({ ok: true, settings: patch })),
    readFile: rec('readFile', (id, job, name) => (name === 'spec.md' ? 'TEXT' : null)),
    preflight: rec('preflight', async () => ({ ok: true })),
    openSession: rec('openSession', async () => ({ ok: true })),
    revoke: rec('revoke', () => ({ ok: true })),
    setAutonomy: rec('setAutonomy', async (id, to) => ({ ok: true, autonomy: { from: 'assisted', to }, jobs: [] })),
    trustBot: rec('trustBot', () => ({ ok: true })),
    seen: rec('seen'),
    ask: rec('ask', async (id, text) => ({ answer: `re: ${text}`, proposal: null })),
  };
  const files = { list: rec('list', () => ['item.md', 'spec.md']) };
  const ipc = fakeIpc();
  registerFactory(ipc.ipcMain, wrappers, () => ({ engine, files, projectIds: () => ['p1', 'p2'] }));
  return { ipc, engine, calls, files };
}

const CHANNELS = ['get-factory-state', 'get-factory-work-items', 'factory-action', 'save-factory-settings', 'read-factory-job-file', 'factory-preflight', 'ask-factory'];

test('it registers the eight channels of the tab and no other', () => {
  const { ipc } = setup();
  assert.deepEqual([...ipc.handlers.keys()].sort(), [...CHANNELS, 'factory-models'].sort());
  assert.equal(ipc.listeners.size, 0);
});

test('the model list answers that OpenCode is not set up when the app has no OpenRouter service', async () => {
  const { ipc } = setup();
  assert.deepEqual(await ipc.invoke('factory-models', 'openrouter', {}), { error: 'OpenCode is not set up in this app.' });
});

test('every channel answers an unknown project with an error and calls nothing', async () => {
  const { ipc, calls } = setup();
  const args = {
    'get-factory-state': [],
    'get-factory-work-items': ['plan'],
    'factory-action': [{ op: 'stop-all' }],
    'save-factory-settings': [{}],
    'read-factory-job-file': ['001-a', ''],
    'factory-preflight': ['/repo'],
    'ask-factory': ['what now?'],
  };
  for (const channel of CHANNELS) {
    for (const project of ['nope', '', '  ', 7, null, undefined, { id: 'p1' }]) {
      assert.deepEqual(await ipc.invoke(channel, project, ...args[channel]), NO_PROJECT, `${channel} ${String(project)}`);
    }
  }
  assert.deepEqual(calls, []);
});

test('get-factory-state reads the state of the project', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('get-factory-state', 'p1'), { projectId: 'p1' });
  assert.deepEqual(calls, [['state', 'p1']]);
});

test('get-factory-work-items takes plan, todo and issue only', async () => {
  const { ipc, calls } = setup();
  for (const source of ['plan', 'todo', 'issue']) assert.deepEqual(await ipc.invoke('get-factory-work-items', 'p2', source), [{ key: 'todo:1' }]);
  assert.deepEqual(
    calls.map(([name, , source]) => [name, source]),
    [
      ['workItems', 'plan'],
      ['workItems', 'todo'],
      ['workItems', 'issue'],
    ],
  );
  for (const source of ['pr', '', 3, undefined, ['plan']]) {
    assert.deepEqual(await ipc.invoke('get-factory-work-items', 'p1', source), { error: 'The source of work is plan, todo or issue.' });
  }
  assert.equal(calls.length, 3);
});

test('save-factory-settings passes an object and refuses anything else', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('save-factory-settings', 'p1', { concurrency: 2 }), { ok: true, settings: { concurrency: 2 } });
  assert.deepEqual(calls, [['saveSettings', 'p1', { concurrency: 2 }]]);
  for (const patch of [null, undefined, 'x', 4, [1]]) {
    assert.deepEqual(await ipc.invoke('save-factory-settings', 'p1', patch), { error: 'The settings to save are not an object.' });
  }
  assert.equal(calls.length, 1);
});

test('read-factory-job-file answers the names, and the text of the file asked for', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('read-factory-job-file', 'p1', '001-a', ''), { names: ['item.md', 'spec.md'], text: null });
  assert.deepEqual(await ipc.invoke('read-factory-job-file', 'p1', '001-a', 'spec.md'), { names: ['item.md', 'spec.md'], text: 'TEXT' });
  assert.deepEqual(await ipc.invoke('read-factory-job-file', 'p1', '001-a', '../x'), { names: ['item.md', 'spec.md'], text: null });
  assert.deepEqual(
    calls.filter(([name]) => name === 'readFile'),
    [
      ['readFile', 'p1', '001-a', 'spec.md'],
      ['readFile', 'p1', '001-a', '../x'],
    ],
  );
  for (const [jobId, name] of [
    ['', ''],
    [3, ''],
    [undefined, 'spec.md'],
    ['001-a', undefined],
    ['001-a', 4],
  ]) {
    assert.deepEqual(await ipc.invoke('read-factory-job-file', 'p1', jobId, name), { error: 'Say which file of which job.' });
  }
});

test('factory-preflight takes the full path of a folder', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('factory-preflight', 'p1', '/repo'), { ok: true });
  assert.deepEqual(calls, [['preflight', 'p1', '/repo']]);
  for (const folder of ['repo', '', ' ', undefined, 5, ['/repo']]) {
    assert.deepEqual(await ipc.invoke('factory-preflight', 'p1', folder), { error: 'Say which folder, by its full path.' });
  }
  assert.equal(calls.length, 1);
});

test('factory-action enqueue: the keys, a level and a folder when there are ones', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['plan:1', 'todo:2'] }), { ok: true, jobs: ['001-a'] });
  await ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['plan:1'], level: 'merge', extra: 'dropped' });
  await ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['plan:2'], folder: '/repo/b' });
  await ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['plan:3'], level: 'spec', folder: '/repo/c' });
  assert.deepEqual(calls, [
    ['enqueue', 'p1', ['plan:1', 'todo:2'], {}],
    ['enqueue', 'p1', ['plan:1'], { level: 'merge' }],
    ['enqueue', 'p1', ['plan:2'], { folder: '/repo/b' }],
    ['enqueue', 'p1', ['plan:3'], { level: 'spec', folder: '/repo/c' }],
  ]);
  for (const bad of [
    { op: 'enqueue' },
    { op: 'enqueue', keys: 'plan:1' },
    { op: 'enqueue', keys: [1] },
    { op: 'enqueue', keys: [''] },
    { op: 'enqueue', keys: ['plan:1'], level: 'all' },
    { op: 'enqueue', keys: ['plan:1'], level: 3 },
    { op: 'enqueue', keys: ['plan:1'], folder: 'repo' },
    { op: 'enqueue', keys: ['plan:1'], folder: '' },
    { op: 'enqueue', keys: ['plan:1'], folder: 4 },
  ]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', bad), WRONG_ACTION);
  }
  assert.equal(calls.length, 4);
});

test('factory-action job: each of the six human actions, built from the checked fields only', async () => {
  const { ipc, calls } = setup();
  const actions = [{ op: 'answer', text: 'yes' }, { op: 'feedback', text: 'tighter' }, { op: 'approve-spec' }, { op: 'retry' }, { op: 'reject', reason: '' }, { op: 'stop' }];
  for (const action of actions) assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'job', jobId: '001-a', action: { ...action, extra: 1 } }), { ok: true });
  assert.deepEqual(
    calls,
    actions.map((action) => ['act', 'p1', '001-a', action]),
  );
  const bads = [
    { op: 'job', action: { op: 'stop' } },
    { op: 'job', jobId: '001-a' },
    { op: 'job', jobId: '001-a', action: 'stop' },
    { op: 'job', jobId: '001-a', action: { op: 'delete' } },
    { op: 'job', jobId: '001-a', action: { op: 'answer', text: ' ' } },
    { op: 'job', jobId: '001-a', action: { op: 'reject' } },
    { op: 'job', jobId: '', action: { op: 'stop' } },
  ];
  for (const bad of bads) assert.deepEqual(await ipc.invoke('factory-action', 'p1', bad), WRONG_ACTION);
  assert.equal(calls.length, actions.length);
});

test('factory-action job: a request that names the stage it was made for is left alone when the job is in another one', async () => {
  const { ipc, calls, engine } = setup();
  engine.state = (id) => ({ projectId: id, jobs: [{ id: '001-a', stage: 'needs-human' }] });
  const stop = (extra) => ipc.invoke('factory-action', 'p1', { op: 'job', jobId: '001-a', action: { op: 'stop' }, ...extra });
  assert.deepEqual(await stop({ stage: 'build' }), { error: 'This job moved on since you looked: refresh and look again.' });
  assert.deepEqual(calls, []);
  assert.deepEqual(await stop({ stage: 'needs-human' }), { ok: true });
  // No stage is no check, and a job the engine does not list is the engine's to answer.
  assert.deepEqual(await stop({}), { ok: true });
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'job', jobId: 'gone', action: { op: 'stop' }, stage: 'build' }), { ok: true });
  assert.deepEqual(
    calls.map(([name, , id]) => [name, id]),
    [
      ['act', '001-a'],
      ['act', '001-a'],
      ['act', 'gone'],
    ],
  );
});

test('factory-action pause, mark, stop-all and open-session', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'pause', on: true }), { ok: true });
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'mark', key: 'plan:9', on: false }), { ok: true });
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'stop-all' }), { ok: true });
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'open-session', jobId: '001-a' }), { ok: true });
  assert.deepEqual(calls, [
    ['pause', 'p1', true],
    ['setMark', 'p1', 'plan:9', false],
    ['stopAll', 'p1'],
    ['openSession', 'p1', '001-a'],
  ]);
  for (const bad of [{ op: 'pause' }, { op: 'pause', on: 'yes' }, { op: 'mark', key: 'plan:9' }, { op: 'mark', on: true }, { op: 'mark', key: '', on: true }, { op: 'open-session' }, { op: 'open-session', jobId: 3 }]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', bad), WRONG_ACTION);
  }
  assert.equal(calls.length, 4);
});

test('factory-action consent: the four consents, with the typed name when given', async () => {
  const { ipc, calls } = setup();
  for (const what of ['enable', 'autopilot']) await ipc.invoke('factory-action', 'p1', { op: 'consent', what });
  await ipc.invoke('factory-action', 'p1', { op: 'consent', what: 'merge', typed: 'My project' });
  await ipc.invoke('factory-action', 'p1', { op: 'consent', what: 'unprotected', typed: '' });
  assert.deepEqual(calls, [
    ['consent', 'p1', 'enable', undefined],
    ['consent', 'p1', 'autopilot', undefined],
    ['consent', 'p1', 'merge', 'My project'],
    ['consent', 'p1', 'unprotected', ''],
  ]);
  for (const bad of [{ op: 'consent' }, { op: 'consent', what: 'everything' }, { op: 'consent', what: 5 }, { op: 'consent', what: 'merge', typed: 4 }]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', bad), WRONG_ACTION);
  }
});

test('factory-action revoke takes one of the four consents back, and seen says the user looked', async () => {
  const { ipc, calls } = setup();
  for (const what of ['enable', 'autopilot', 'merge', 'unprotected']) assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'revoke', what, extra: 1 }), { ok: true });
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'seen', extra: 1 }), { ok: true });
  assert.deepEqual(calls, [
    ['revoke', 'p1', 'enable'],
    ['revoke', 'p1', 'autopilot'],
    ['revoke', 'p1', 'merge'],
    ['revoke', 'p1', 'unprotected'],
    ['seen', 'p1'],
  ]);
  for (const bad of [{ op: 'revoke' }, { op: 'revoke', what: 'everything' }, { op: 'revoke', what: 5 }]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', bad), WRONG_ACTION);
  }
  assert.equal(calls.length, 5);
});

test('factory-action autonomy: one of the four levels, the typed name and run now when given', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'autonomy', to: 'pr' }), { ok: true, autonomy: { from: 'assisted', to: 'pr' }, jobs: [] });
  await ipc.invoke('factory-action', 'p1', { op: 'autonomy', to: 'merge', typed: 'My project', runNow: true, extra: 'dropped' });
  await ipc.invoke('factory-action', 'p1', { op: 'autonomy', to: 'manual', runNow: false });
  await ipc.invoke('factory-action', 'p1', { op: 'autonomy', to: 'assisted', typed: '' });
  assert.deepEqual(calls, [
    ['setAutonomy', 'p1', 'pr', {}],
    ['setAutonomy', 'p1', 'merge', { typed: 'My project', runNow: true }],
    ['setAutonomy', 'p1', 'manual', { runNow: false }],
    ['setAutonomy', 'p1', 'assisted', { typed: '' }],
  ]);
  for (const bad of [{ op: 'autonomy' }, { op: 'autonomy', to: 'spec' }, { op: 'autonomy', to: 'everything' }, { op: 'autonomy', to: 3 }, { op: 'autonomy', to: 'pr', typed: 4 }, { op: 'autonomy', to: 'pr', runNow: 'yes' }, { op: 'autonomy', to: 'pr', runNow: 1 }]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', bad), WRONG_ACTION, JSON.stringify(bad));
  }
  assert.equal(calls.length, 4);
});

test('factory-action trust-bot: the login of a bot, as text', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('factory-action', 'p1', { op: 'trust-bot', login: 'sentry-io[bot]', extra: 1 }), { ok: true });
  assert.deepEqual(calls, [['trustBot', 'p1', 'sentry-io[bot]']]);
  for (const bad of [{ op: 'trust-bot' }, { op: 'trust-bot', login: '' }, { op: 'trust-bot', login: '  ' }, { op: 'trust-bot', login: 4 }, { op: 'trust-bot', login: ['a'] }]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', bad), WRONG_ACTION);
  }
  assert.equal(calls.length, 1);
});

test('ask-factory passes a question of reasonable size to the engine and nothing else', async () => {
  const { ipc, calls } = setup();
  assert.deepEqual(await ipc.invoke('ask-factory', 'p1', 'what is stuck?'), { answer: 're: what is stuck?', proposal: null });
  assert.deepEqual(calls, [['ask', 'p1', 'what is stuck?']]);
  for (const text of ['', '   ', 5, undefined, null, ['x']]) {
    assert.deepEqual(await ipc.invoke('ask-factory', 'p1', text), { error: 'Write what you want to ask.' });
  }
  assert.deepEqual(await ipc.invoke('ask-factory', 'p1', 'x'.repeat(2001)), { error: 'Keep the question under 2000 characters.' });
  assert.equal((await ipc.invoke('ask-factory', 'p1', 'x'.repeat(2000))).answer.length, 2004);
  assert.equal(calls.length, 2);
});

test('factory-action refuses what is not an action, and names that are not parsers', async () => {
  const { ipc, calls } = setup();
  for (const bad of [undefined, null, 'stop-all', 3, [], {}, { op: 4 }, { op: 'delete-everything' }, { op: 'toString' }, { op: '__proto__' }, { op: 'constructor' }]) {
    assert.deepEqual(await ipc.invoke('factory-action', 'p1', bad), WRONG_ACTION);
  }
  assert.deepEqual(calls, []);
});

/** main.ts's guarded, in short: an error a handler throws is answered as { error }. */
const catching = {
  guarded:
    (fn) =>
    async (_event, ...args) => {
      try {
        return await fn(...args);
      } catch (err) {
        return { error: err.message };
      }
    },
};

test('an error the engine or the job files throw becomes an { error } answer', async () => {
  const ipc = fakeIpc();
  const engine = {
    state: () => {
      throw new Error('the database is closed');
    },
  };
  const files = {
    list: () => {
      throw new Error('Not a job id: "../x".');
    },
  };
  registerFactory(ipc.ipcMain, catching, () => ({ engine, files, projectIds: () => ['p1'] }));
  assert.deepEqual(await ipc.invoke('get-factory-state', 'p1'), { error: 'the database is closed' });
  assert.deepEqual(await ipc.invoke('read-factory-job-file', 'p1', '../x', ''), { error: 'Not a job id: "../x".' });
});
