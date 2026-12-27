// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { bindRemoteFactory } = require(srcPaths.file('remote-factory'));

const job = (over = {}) => ({
  id: '1-add-thing',
  projectId: 'p1',
  seq: 1,
  item: { key: 'todo:1', source: 'todo', id: '1', title: 'Add the thing', body: 'FULL BODY', provenance: { trusted: true } },
  folder: '/home/me/repo',
  stage: 'needs-human',
  level: 'pr',
  round: 1,
  roundLimit: 3,
  surfaces: [],
  reviewers: {},
  reviews: {},
  baseBranch: 'main',
  worktree: '/data/worktrees/1',
  dependsOn: [],
  builderSessionId: 'sess-1',
  costUsd: 0.5,
  createdAt: '2026-12-18T10:00:00Z',
  updatedAt: '2026-12-18T11:00:00Z',
  active: false,
  ...over,
});

/** A fake engine that records what it is asked, and an API over the methods remote-factory.ts allows. */
function setup(t) {
  const calls = [];
  const record =
    (name, answer) =>
    (...args) => {
      calls.push([name, ...args]);
      return answer;
    };
  const state = {
    projectId: 'p1',
    settings: { enabled: true, level: 'pr', autonomy: 'assisted', autopilot: false, concurrency: 1, dailyJobs: 5, folders: { '/x': { checkCommand: 'make check' } } },
    paused: false,
    running: 0,
    startedToday: 0,
    quota: null,
    marks: ['todo:1'],
    jobs: [job()],
    folders: [{ path: '/home/me/repo', baseBranch: 'main', baseAuto: true, checkCommand: '', checkAuto: true, submodules: false }],
    files: { 'spec.md': 'the spec' },
  };
  const engine = {
    state: (projectId) => {
      calls.push(['state', projectId]);
      return state;
    },
    enqueue: async (...args) => {
      calls.push(['enqueue', ...args]);
      return { ok: true, jobs: ['2-x'] };
    },
    act: async (...args) => {
      calls.push(['act', ...args]);
      return { ok: true };
    },
    pause: record('pause'),
    stopAll: record('stopAll'),
    setMark: record('setMark'),
    setAutonomy: async (...args) => {
      calls.push(['setAutonomy', ...args]);
      return state.autonomyAnswer ?? { ok: true, autonomy: { from: 'assisted', to: args[1] }, jobs: [] };
    },
    providerConsent: (...args) => {
      calls.push(['providerConsent', ...args]);
      return { ok: true };
    },
    consent: (...args) => {
      calls.push(['consent', ...args]);
      return { ok: true };
    },
    revoke: (...args) => {
      calls.push(['revoke', ...args]);
      return { ok: true };
    },
    trustBot: (...args) => {
      calls.push(['trustBot', ...args]);
      return { ok: true };
    },
    offerOpencode: (...args) => {
      calls.push(['offerOpencode', ...args]);
      return { ok: true };
    },
    seen: (...args) => {
      calls.push(['seen', ...args]);
    },
    workItems: async (...args) => {
      calls.push(['workItems', ...args]);
      return [{ key: 'todo:1', source: 'todo', id: '1', title: 'A todo', body: 'THE BODY', provenance: { trusted: true } }];
    },
    saveSettings: (...args) => {
      calls.push(['saveSettings', ...args]);
      return { ok: true, settings: state.settings };
    },
    preflight: async (...args) => {
      calls.push(['preflight', ...args]);
      return { ok: true, local: false, maxLevel: 'pr', repo: 'a/b', items: [] };
    },
    readFile: (...args) => {
      calls.push(['readFile', ...args]);
      return state.files[args[2]] ?? null;
    },
  };
  const files = {
    list: (...args) => {
      calls.push(['list', ...args]);
      return ['spec.md', 'build.log'];
    },
  };
  const openrouter = {
    setKey: async (key) => {
      calls.push(['setKey', key]);
      return { ok: true };
    },
  };
  const unbind = bindRemoteFactory({ engine, files, openrouter, projectIds: () => ['p1'] });
  t.after(unbind);
  const handlers = { 'ask-factory': { fn: async (_event, ...args) => ({ answer: 'asked', args }) } };
  const api = createRemoteApi({ getHandler: (channel) => handlers[channel] });
  return { api, calls, state };
}

test('a phone reads the state of a project, trimmed to what it needs', async (t) => {
  const { api } = setup(t);
  const { result } = await api.call('get-factory-state', ['p1']);
  assert.equal(result.projectId, 'p1');
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].title, 'Add the thing');
  const text = JSON.stringify(result);
  // What a phone has no use for stays out: the worktree, the text of the work item.
  for (const secret of ['/data/worktrees', 'FULL BODY']) assert.ok(!text.includes(secret), secret);
  // What it needs to do what the tab does comes in: the settings, the folders, the marks, the job's folder and builder session.
  assert.equal(result.settings.folders['/x'].checkCommand, 'make check');
  assert.deepEqual(result.marks, ['todo:1']);
  assert.equal(result.folders[0].path, '/home/me/repo');
  assert.equal(result.jobs[0].folder, '/home/me/repo');
  assert.equal(result.jobs[0].builderSessionId, 'sess-1');
  assert.equal(result.jobs[0].hasWorktree, true);
  assert.equal(result.jobs[0].itemKey, 'todo:1');
});

test('the methods answer an error for a project the computer does not have, and before the engine is given', async (t) => {
  const { api } = setup(t);
  assert.deepEqual(await api.call('get-factory-state', ['nope']), { result: { error: 'There is no such project.' } });
  assert.deepEqual(await api.call('factory-action', ['nope', { op: 'stop-all' }]), { result: { error: 'There is no such project.' } });
  bindRemoteFactory({ engine: {}, projectIds: () => [] })();
  assert.deepEqual(await api.call('get-factory-state', ['p1']), { result: { error: 'The factory is not running on this computer.' } });
});

test('unbinding an engine that is no longer the bound one leaves the newer one in place', async (t) => {
  const { api } = setup(t);
  const first = bindRemoteFactory({ engine: { state: () => ({ settings: {}, jobs: [] }) }, projectIds: () => ['p1'] });
  const second = bindRemoteFactory({ engine: { state: () => ({ settings: { enabled: false }, jobs: [] }) }, projectIds: () => ['p1'] });
  first();
  assert.equal((await api.call('get-factory-state', ['p1'])).result.enabled, false);
  second();
});

test('every action a phone may take reaches the engine', async (t) => {
  const { api, calls } = setup(t);
  const cases = [
    [{ op: 'job', jobId: 'j', action: { op: 'answer', text: 'yes' } }, ['act', 'p1', 'j', { op: 'answer', text: 'yes' }]],
    [{ op: 'job', jobId: 'j', action: { op: 'feedback', text: 'change it' } }, ['act', 'p1', 'j', { op: 'feedback', text: 'change it' }]],
    [{ op: 'job', jobId: 'j', action: { op: 'reject', reason: '' } }, ['act', 'p1', 'j', { op: 'reject', reason: '' }]],
    [{ op: 'job', jobId: 'j', action: { op: 'approve-spec' } }, ['act', 'p1', 'j', { op: 'approve-spec' }]],
    [{ op: 'job', jobId: 'j', action: { op: 'retry' } }, ['act', 'p1', 'j', { op: 'retry' }]],
    [{ op: 'job', jobId: 'j', action: { op: 'stop' } }, ['act', 'p1', 'j', { op: 'stop' }]],
    [{ op: 'enqueue', keys: ['todo:1'] }, ['enqueue', 'p1', ['todo:1'], { level: 'pr' }]],
    [{ op: 'enqueue', keys: ['todo:1'], level: 'spec' }, ['enqueue', 'p1', ['todo:1'], { level: 'spec' }]],
    [{ op: 'enqueue', keys: ['todo:1'], level: null }, ['enqueue', 'p1', ['todo:1'], { level: 'pr' }]],
    [{ op: 'pause', on: true }, ['pause', 'p1', true]],
    [{ op: 'mark', key: 'todo:1', on: false }, ['setMark', 'p1', 'todo:1', false]],
    [{ op: 'stop-all' }, ['stopAll', 'p1']],
  ];
  for (const [action, call] of cases) {
    calls.length = 0;
    const reply = await api.call('factory-action', ['p1', action]);
    assert.equal(reply.error, undefined, JSON.stringify(action));
    assert.deepEqual(
      calls.filter(([name]) => name !== 'state'),
      [call],
      JSON.stringify(action),
    );
  }
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'pause', on: true }]), { result: { ok: true } });
});

test('30: work a phone queues never merges alone: the level of the project is capped at a pull request', async (t) => {
  const { api, calls, state } = setup(t);
  const queued = async (action) => {
    calls.length = 0;
    await api.call('factory-action', ['p1', action]);
    return calls.find(([name]) => name === 'enqueue')[3];
  };
  for (const [level, asked, expected] of [
    ['merge', undefined, 'pr'],
    ['merge', null, 'pr'],
    ['merge', 'spec', 'spec'],
    ['spec', undefined, 'spec'],
    ['pr', undefined, 'pr'],
  ]) {
    state.settings.level = level;
    assert.deepEqual(await queued({ op: 'enqueue', keys: ['todo:1'], ...(asked === undefined ? {} : { level: asked }) }), { level: expected }, `${level} ${asked}`);
  }
});

test('a phone marks work at any level, as the tab does: the engine decides what the level allows', async (t) => {
  const { api, calls, state } = setup(t);
  for (const level of ['spec', 'pr', 'merge']) {
    state.settings.level = level;
    calls.length = 0;
    assert.deepEqual(await api.call('factory-action', ['p1', { op: 'mark', key: 'todo:5', on: true }]), { result: { ok: true } }, level);
    assert.deepEqual(
      calls.filter(([name]) => name === 'setMark'),
      [['setMark', 'p1', 'todo:5', true]],
      level,
    );
  }
});

test('a phone sets the level of autonomy, up or down, with what the engine asks for, and answers what the engine answers', async (t) => {
  const { api, calls, state } = setup(t);
  const set = async (action) => {
    calls.length = 0;
    const reply = await api.call('factory-action', ['p1', { op: 'autonomy', ...action }]);
    return [reply, calls.filter(([name]) => name === 'setAutonomy')];
  };
  assert.deepEqual(await set({ to: 'manual' }), [{ result: { ok: true, autonomy: { from: 'assisted', to: 'manual' }, jobs: [] } }, [['setAutonomy', 'p1', 'manual', {}]]]);
  assert.deepEqual((await set({ from: 'assisted', to: 'merge', typed: 'Project', runNow: true }))[1], [['setAutonomy', 'p1', 'merge', { typed: 'Project', runNow: true }]]);
  assert.deepEqual((await set({ from: 'assisted', to: 'pr', runNow: false }))[1], [['setAutonomy', 'p1', 'pr', { runNow: false }]]);
  state.autonomyAnswer = { error: 'Type the name of the project to confirm.' };
  assert.deepEqual(await set({ from: 'assisted', to: 'merge' }), [{ result: { error: 'Type the name of the project to confirm.' } }, [['setAutonomy', 'p1', 'merge', {}]]]);
});

test('a change of the level names the level the phone saw: one that moved on is left alone, and without it only a step down is made', async (t) => {
  const { api, calls, state } = setup(t);
  const set = async (action) => {
    calls.length = 0;
    const reply = await api.call('factory-action', ['p1', { op: 'autonomy', ...action }]);
    return [reply.result, calls.some(([name]) => name === 'setAutonomy')];
  };
  // The engine is at L1 and the phone looked when it was at L0, or at L3: nothing is raised or lowered on a view that is out of date.
  assert.deepEqual(await set({ from: 'manual', to: 'pr' }), [{ error: 'The level is now L1 Assisted. Look again.' }, false]);
  assert.deepEqual(await set({ from: 'merge', to: 'manual' }), [{ error: 'The level is now L1 Assisted. Look again.' }, false]);
  // A raise with no level seen is one an older phone never made: refused. A step down or the same level goes through.
  assert.deepEqual(await set({ to: 'pr' }), [{ error: 'Update Axiboard on this phone to raise the level of autonomy.' }, false]);
  assert.deepEqual(await set({ to: 'merge', typed: 'Project' }), [{ error: 'Update Axiboard on this phone to raise the level of autonomy.' }, false]);
  assert.equal((await set({ to: 'manual' }))[1], true);
  assert.equal((await set({ to: 'assisted', runNow: true }))[1], true);
  assert.equal((await set({ from: 'assisted', to: 'pr' }))[1], true);
  // Settings that name no autonomy still have one, from the level and the autopilot.
  delete state.settings.autonomy;
  assert.equal((await set({ from: 'assisted', to: 'manual' }))[1], true);
  assert.equal((await set({ from: 'manual', to: 'pr' }))[1], false);
});

test('a phone names no level that does not exist, and no other field of the op', async (t) => {
  const { api, calls } = setup(t);
  for (const bad of [
    { op: 'autonomy', to: 'spec' },
    { op: 'autonomy', to: 'full' },
    { op: 'autonomy' },
    { op: 'autonomy', to: 'manual', typed: 7 },
    { op: 'autonomy', to: 'manual', typed: 'x'.repeat(201) },
    { op: 'autonomy', to: 'manual', runNow: 'yes' },
    { op: 'autonomy', to: 'manual', extra: true },
    { op: 'autonomy', from: 'spec', to: 'manual' },
    { op: 'autonomy', from: 5, to: 'manual' },
    { op: 'trust-bot' },
    { op: 'trust-bot', login: '' },
    { op: 'trust-bot', login: 'x'.repeat(101) },
  ]) {
    assert.equal((await api.call('factory-action', ['p1', bad])).error, 'Wrong parameter 2 for factory-action', JSON.stringify(bad));
  }
  assert.deepEqual(calls, []);
});

test('a phone gives a consent and takes it back, with the name typed where the engine asks for it', async (t) => {
  const { api, calls } = setup(t);
  for (const what of ['enable', 'autopilot', 'merge', 'unprotected']) {
    calls.length = 0;
    assert.deepEqual(await api.call('factory-action', ['p1', { op: 'consent', what, ...(what === 'merge' ? { typed: 'Project' } : {}) }]), { result: { ok: true } });
    assert.deepEqual(
      calls.filter(([name]) => name === 'consent'),
      [['consent', 'p1', what, what === 'merge' ? 'Project' : undefined]],
    );
    calls.length = 0;
    assert.deepEqual(await api.call('factory-action', ['p1', { op: 'revoke', what }]), { result: { ok: true } });
    assert.deepEqual(
      calls.filter(([name]) => name === 'revoke'),
      [['revoke', 'p1', what]],
    );
  }
  for (const bad of [{ op: 'consent' }, { op: 'consent', what: 'everything' }, { op: 'consent', what: 'merge', typed: 5 }, { op: 'revoke', what: 'nothing' }, { op: 'revoke', what: 'merge', typed: 'x' }]) {
    assert.equal((await api.call('factory-action', ['p1', bad])).error, 'Wrong parameter 2 for factory-action', JSON.stringify(bad));
  }
});

test('a phone gives and takes back the consent that the code goes to Codex or OpenCode, offers OpenCode, and sets the OpenRouter key', async (t) => {
  const { api, calls } = setup(t);
  for (const on of [true, false]) {
    assert.deepEqual(await api.call('factory-action', ['p1', { op: 'provider-consent', provider: 'codex', on }]), { result: { ok: true } });
    assert.deepEqual(await api.call('factory-action', ['p1', { op: 'provider-consent', provider: 'opencode', on }]), { result: { ok: true } });
    assert.deepEqual(await api.call('factory-action', ['p1', { op: 'opencode-offered', on }]), { result: { ok: true } });
  }
  assert.deepEqual(
    calls.filter(([name]) => name === 'providerConsent'),
    [
      ['providerConsent', 'p1', 'codex', true],
      ['providerConsent', 'p1', 'opencode', true],
      ['providerConsent', 'p1', 'codex', false],
      ['providerConsent', 'p1', 'opencode', false],
    ],
  );
  assert.deepEqual(
    calls.filter(([name]) => name === 'offerOpencode'),
    [
      ['offerOpencode', 'p1', true],
      ['offerOpencode', 'p1', false],
    ],
  );
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'provider-key', provider: 'openrouter', key: 'sk-or-123' }]), { result: { ok: true } });
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'provider-key', provider: 'openrouter', key: null }]), { result: { ok: true } });
  assert.deepEqual(
    calls.filter(([name]) => name === 'setKey'),
    [
      ['setKey', 'sk-or-123'],
      ['setKey', null],
    ],
  );
  for (const bad of [
    { op: 'provider-consent', provider: 'claude', on: false },
    { op: 'provider-consent', provider: 'codex' },
    { op: 'provider-consent', on: false },
    { op: 'opencode-offered' },
    { op: 'provider-key', provider: 'openai', key: 'k' },
    { op: 'provider-key', provider: 'openrouter' },
    { op: 'provider-key', provider: 'openrouter', key: '' },
    { op: 'provider-key', provider: 'openrouter', key: 'k'.repeat(501) },
  ]) {
    assert.equal((await api.call('factory-action', ['p1', bad])).error, 'Wrong parameter 2 for factory-action', JSON.stringify(bad));
  }
});

test('the OpenRouter key has nowhere to go when the app has no OpenCode set up', async () => {
  const unbind = bindRemoteFactory({ engine: {}, files: { list: () => [] }, projectIds: () => ['p1'] });
  const api = createRemoteApi({ getHandler: () => null });
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'provider-key', provider: 'openrouter', key: 'k' }]), { result: { error: 'OpenCode is not set up in this app.' } });
  unbind();
});

test('a phone trusts a bot, says it looked at the tab, and names a folder for the work it queues', async (t) => {
  const { api, calls } = setup(t);
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'trust-bot', login: 'sentry[bot]' }]), { result: { ok: true } });
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'seen' }]), { result: { ok: true } });
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'enqueue', keys: ['todo:1'], level: 'merge', folder: '/home/me/repo' }]), { result: { ok: true, jobs: ['2-x'] } });
  assert.deepEqual(
    calls.filter(([name]) => ['trustBot', 'seen', 'enqueue'].includes(name)),
    [
      ['trustBot', 'p1', 'sentry[bot]'],
      ['seen', 'p1'],
      ['enqueue', 'p1', ['todo:1'], { level: 'merge', folder: '/home/me/repo' }],
    ],
  );
  assert.equal((await api.call('factory-action', ['p1', { op: 'enqueue', keys: ['todo:1'], folder: '' }])).error, 'Wrong parameter 2 for factory-action');
});

test('what a phone queues without naming a level never merges alone, and with one it is what the engine allows', async (t) => {
  const { api, calls, state } = setup(t);
  state.settings.level = 'merge';
  await api.call('factory-action', ['p1', { op: 'enqueue', keys: ['todo:1'] }]);
  await api.call('factory-action', ['p1', { op: 'enqueue', keys: ['todo:1'], level: 'merge' }]);
  assert.deepEqual(
    calls.filter(([name]) => name === 'enqueue').map((call) => call[3]),
    [{ level: 'pr' }, { level: 'merge' }],
  );
});

test('a consent, a setting, the autopilot and anything else the tab cannot do from a phone are refused before the engine', async (t) => {
  const { api, calls } = setup(t);
  const refused = [
    { op: 'open-session', jobId: 'j' },
    { op: 'save-settings', patch: { autopilot: true } },
    { op: 'enqueue', keys: [].concat(new Array(51).fill('k')) },
    { op: 'enqueue', keys: [''] },
    { op: 'enqueue' },
    { op: 'enqueue', keys: ['k'], extra: 1 },
    { op: 'enqueue', keys: ['k'], level: 'all' },
    { op: 'job', jobId: 'j', action: { op: 'merge' } },
    { op: 'job', jobId: 'j', action: { op: 'answer' } },
    { op: 'job', jobId: 'j', action: { op: 'answer', text: '   ' } },
    { op: 'job', jobId: 'j', action: { op: 'stop', text: 'x' } },
    { op: 'job', jobId: 'j', action: { op: 'reject' } },
    { op: 'job', jobId: '', action: { op: 'stop' } },
    { op: 'job', jobId: 'j', action: { op: 'stop' }, stage: 'nowhere' },
    { op: 'job', jobId: 'j' },
    { op: 'pause' },
    { op: 'pause', on: 'yes' },
    { op: 'mark', key: 'k' },
    { op: 'stop-all', now: true },
    { op: 'seen', now: true },
    { op: 'toString' },
    { op: 7 },
    {},
    [],
    'stop-all',
    null,
  ];
  for (const action of refused) {
    const reply = await api.call('factory-action', ['p1', action]);
    assert.equal(reply.error, 'Wrong parameter 2 for factory-action', JSON.stringify(action));
  }
  assert.equal((await api.call('factory-action', [7, { op: 'stop-all' }])).error, 'Wrong parameter 1 for factory-action');
  assert.deepEqual(calls, []);
});

test('an action on a job the phone saw in another stage is left alone', async (t) => {
  const { api, calls, state } = setup(t);
  const stop = (stage) => ({ op: 'job', jobId: '1-add-thing', action: { op: 'stop' }, stage });
  const moved = await api.call('factory-action', ['p1', stop('build')]);
  assert.deepEqual(moved, { result: { error: 'This job moved on since you looked: refresh and look again.' } });
  assert.equal(
    calls.some(([name]) => name === 'act'),
    false,
  );
  assert.deepEqual(await api.call('factory-action', ['p1', stop('needs-human')]), { result: { ok: true } });
  // A job the engine does not list is the engine's to answer; no stage asked for is no check.
  calls.length = 0;
  await api.call('factory-action', ['p1', { op: 'job', jobId: 'gone', action: { op: 'stop' }, stage: 'build' }]);
  await api.call('factory-action', ['p1', { op: 'job', jobId: '1-add-thing', action: { op: 'stop' }, stage: null }]);
  assert.deepEqual(calls.filter(([name]) => name === 'act').length, 2);
  assert.equal(state.jobs.length, 1);
});

test("ask-factory goes to the tab's handler, with its text checked", async (t) => {
  const { api } = setup(t);
  assert.deepEqual(await api.call('ask-factory', ['p1', 'what happened?']), { result: { answer: 'asked', args: ['p1', 'what happened?'] } });
  assert.equal((await api.call('ask-factory', ['p1', '  '])).error, 'Wrong parameter 2 for ask-factory');
  assert.equal((await api.call('ask-factory', ['p1', 'x'.repeat(2001)])).error, 'Wrong parameter 2 for ask-factory');
  assert.equal((await api.call('ask-factory', ['p1', 5])).error, 'Wrong parameter 2 for ask-factory');
});

test('a phone hears factory-changed', () => {
  assert.equal(createRemoteApi({ getHandler: () => null }).forwardsEvent('factory-changed'), true);
});
