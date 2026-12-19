// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { bindRemoteFactory } = require(srcPaths.file('remote-factory'));

const job = (over = {}) => ({
  id: '1-add-thing', projectId: 'p1', seq: 1, item: { key: 'todo:1', source: 'todo', id: '1', title: 'Add the thing', body: 'FULL BODY', provenance: { trusted: true } },
  folder: '/home/me/repo', stage: 'needs-human', level: 'pr', round: 1, roundLimit: 3, surfaces: [], reviewers: {}, reviews: {},
  baseBranch: 'main', worktree: '/data/worktrees/1', dependsOn: [], builderSessionId: 'sess-1', costUsd: 0.5,
  createdAt: '2026-12-18T10:00:00Z', updatedAt: '2026-12-18T11:00:00Z', active: false, ...over,
});

/** A fake engine that records what it is asked, and an API over the methods remote-factory.ts allows. */
function setup(t) {
  const calls = [];
  const record = (name, answer) => (...args) => { calls.push([name, ...args]); return answer; };
  const state = { projectId: 'p1', settings: { enabled: true, level: 'pr', autonomy: 'assisted', autopilot: false, concurrency: 1, dailyJobs: 5, folders: { '/x': { checkCommand: 'rm -rf /' } } }, paused: false, running: 0, startedToday: 0, quota: null, marks: [], jobs: [job()] };
  const engine = {
    state: (projectId) => { calls.push(['state', projectId]); return state; },
    enqueue: async (...args) => { calls.push(['enqueue', ...args]); return { ok: true, jobs: ['2-x'] }; },
    act: async (...args) => { calls.push(['act', ...args]); return { ok: true }; },
    pause: record('pause'), stopAll: record('stopAll'), setMark: record('setMark'),
    setAutonomy: async (...args) => { calls.push(['setAutonomy', ...args]); return state.autonomyAnswer ?? { ok: true, autonomy: { from: 'assisted', to: args[1] }, jobs: [] }; },
    providerConsent: (...args) => { calls.push(['providerConsent', ...args]); return { ok: true }; },
  };
  const unbind = bindRemoteFactory({ engine, projectIds: () => ['p1'] });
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
  for (const secret of ['/home/me/repo', '/data/worktrees', 'sess-1', 'FULL BODY', 'rm -rf']) assert.ok(!text.includes(secret), secret);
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
    assert.deepEqual(calls.filter(([name]) => name !== 'state'), [call], JSON.stringify(action));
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
  for (const [level, asked, expected] of [['merge', undefined, 'pr'], ['merge', null, 'pr'], ['merge', 'spec', 'spec'], ['spec', undefined, 'spec'], ['pr', undefined, 'pr']]) {
    state.settings.level = level;
    assert.deepEqual(await queued({ op: 'enqueue', keys: ['todo:1'], ...(asked === undefined ? {} : { level: asked }) }), { level: expected }, `${level} ${asked}`);
  }
});

test('a phone marks no work at the level that merges alone: the autopilot would queue it at that level, with nobody to look at it', async (t) => {
  const { api, calls, state } = setup(t);
  const mark = async (level, on) => {
    state.settings.level = level;
    calls.length = 0;
    const reply = await api.call('factory-action', ['p1', { op: 'mark', key: 'todo:5', on }]);
    return [reply, calls.filter(([name]) => name === 'setMark')];
  };
  assert.deepEqual(await mark('pr', true), [{ result: { ok: true } }, [['setMark', 'p1', 'todo:5', true]]]);
  assert.deepEqual(await mark('spec', true), [{ result: { ok: true } }, [['setMark', 'p1', 'todo:5', true]]]);
  assert.deepEqual(await mark('merge', true), [{ result: { error: 'Work that is marked here merges alone: mark it on the computer.' } }, []]);
  assert.deepEqual(await mark('merge', false), [{ result: { ok: true } }, [['setMark', 'p1', 'todo:5', false]]], 'a mark can always be taken back');
});

test('a phone lowers the level of autonomy and never raises it', async (t) => {
  const { api, calls, state } = setup(t);
  const set = async (autonomy, to) => {
    state.settings.autonomy = autonomy;
    calls.length = 0;
    const reply = await api.call('factory-action', ['p1', { op: 'autonomy', to }]);
    return [reply, calls.filter(([name]) => name === 'setAutonomy')];
  };
  assert.deepEqual(await set('merge', 'assisted'), [{ result: { ok: true } }, [['setAutonomy', 'p1', 'assisted', {}]]]);
  assert.deepEqual(await set('pr', 'manual'), [{ result: { ok: true } }, [['setAutonomy', 'p1', 'manual', {}]]]);
  assert.deepEqual(await set('assisted', 'manual'), [{ result: { ok: true } }, [['setAutonomy', 'p1', 'manual', {}]]]);
  assert.deepEqual(await set('assisted', 'assisted'), [{ result: { ok: true } }, [['setAutonomy', 'p1', 'assisted', {}]]], 'the level it already is: nothing is raised');
  assert.deepEqual(await set('manual', 'assisted'), [{ result: { error: 'Raising the autonomy is done on the computer.' } }, []]);
  state.autonomyAnswer = { error: 'nope' };
  assert.deepEqual(await set('pr', 'manual'), [{ result: { error: 'nope' } }, [['setAutonomy', 'p1', 'manual', {}]]]);
});

test('a phone names no level above the first two, and no other field of the op', async (t) => {
  const { api, calls } = setup(t);
  for (const bad of [{ op: 'autonomy', to: 'pr' }, { op: 'autonomy', to: 'merge' }, { op: 'autonomy', to: 'spec' }, { op: 'autonomy' }, { op: 'autonomy', to: 'manual', typed: 'Proj' },
    { op: 'autonomy', to: 'manual', runNow: true }, { op: 'trust-bot', login: 'x[bot]' }]) {
    assert.equal((await api.call('factory-action', ['p1', bad])).error, 'Wrong parameter 2 for factory-action', JSON.stringify(bad));
  }
  assert.deepEqual(calls, []);
});

test('a phone may take back the consent that the code goes to Codex or OpenCode, and never give it', async (t) => {
  const { api, calls } = setup(t);
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'provider-consent', provider: 'codex', on: false }]), { result: { ok: true } });
  assert.deepEqual(await api.call('factory-action', ['p1', { op: 'provider-consent', provider: 'opencode', on: false }]), { result: { ok: true } });
  assert.deepEqual(calls.filter(([name]) => name === 'providerConsent'), [['providerConsent', 'p1', 'codex', false], ['providerConsent', 'p1', 'opencode', false]]);
  calls.length = 0;
  for (const bad of [{ op: 'provider-consent', provider: 'codex', on: true }, { op: 'provider-consent', provider: 'claude', on: false }, { op: 'provider-consent', provider: 'codex' }, { op: 'provider-consent', on: false }]) {
    assert.equal((await api.call('factory-action', ['p1', bad])).error, 'Wrong parameter 2 for factory-action', JSON.stringify(bad));
  }
  assert.deepEqual(calls, []);
});

test('a consent, a setting, the autopilot, a merge alone and anything else the tab can do are refused before the engine', async (t) => {
  const { api, calls } = setup(t);
  const refused = [
    { op: 'consent', what: 'merge', typed: 'x' }, { op: 'consent', what: 'enable' }, { op: 'revoke', what: 'merge' },
    { op: 'opencode-offered', on: true }, { op: 'opencode-offered', on: false }, { op: 'provider-key', provider: 'openrouter', key: null },
    { op: 'seen' }, { op: 'open-session', jobId: 'j' }, { op: 'save-settings', patch: { autopilot: true } },
    { op: 'enqueue', keys: ['todo:1'], level: 'merge' }, { op: 'enqueue', keys: [] .concat(new Array(51).fill('k')) },
    { op: 'enqueue', keys: [''] }, { op: 'enqueue' }, { op: 'enqueue', keys: ['k'], extra: 1 },
    { op: 'job', jobId: 'j', action: { op: 'merge' } }, { op: 'job', jobId: 'j', action: { op: 'answer' } },
    { op: 'job', jobId: 'j', action: { op: 'answer', text: '   ' } }, { op: 'job', jobId: 'j', action: { op: 'stop', text: 'x' } },
    { op: 'job', jobId: 'j', action: { op: 'reject' } }, { op: 'job', jobId: '', action: { op: 'stop' } },
    { op: 'job', jobId: 'j', action: { op: 'stop' }, stage: 'nowhere' }, { op: 'job', jobId: 'j' },
    { op: 'pause' }, { op: 'pause', on: 'yes' }, { op: 'mark', key: 'k' }, { op: 'stop-all', now: true },
    { op: 'toString' }, { op: 7 }, {}, [], 'stop-all', null,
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
  assert.equal(calls.some(([name]) => name === 'act'), false);
  assert.deepEqual(await api.call('factory-action', ['p1', stop('needs-human')]), { result: { ok: true } });
  // A job the engine does not list is the engine's to answer; no stage asked for is no check.
  calls.length = 0;
  await api.call('factory-action', ['p1', { op: 'job', jobId: 'gone', action: { op: 'stop' }, stage: 'build' }]);
  await api.call('factory-action', ['p1', { op: 'job', jobId: '1-add-thing', action: { op: 'stop' }, stage: null }]);
  assert.deepEqual(calls.filter(([name]) => name === 'act').length, 2);
  assert.equal(state.jobs.length, 1);
});

test('ask-factory goes to the tab\'s handler, with its text checked', async (t) => {
  const { api } = setup(t);
  assert.deepEqual(await api.call('ask-factory', ['p1', 'what happened?']), { result: { answer: 'asked', args: ['p1', 'what happened?'] } });
  assert.equal((await api.call('ask-factory', ['p1', '  '])).error, 'Wrong parameter 2 for ask-factory');
  assert.equal((await api.call('ask-factory', ['p1', 'x'.repeat(2001)])).error, 'Wrong parameter 2 for ask-factory');
  assert.equal((await api.call('ask-factory', ['p1', 5])).error, 'Wrong parameter 2 for ask-factory');
});

test('a phone hears factory-changed', () => {
  assert.equal(createRemoteApi({ getHandler: () => null }).forwardsEvent('factory-changed'), true);
});
