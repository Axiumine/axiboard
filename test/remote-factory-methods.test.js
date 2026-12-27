// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired phone asks of the factory besides its state and its actions: the work it could take, the settings it saves, the
// check of a folder, the files of a job and the models of OpenRouter. Each field is checked before the engine is called.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { bindRemoteFactory } = require(srcPaths.file('remote-factory'));

/** A fake engine that records what it is asked, and an API over the methods remote-factory.ts allows. */
function setup(t, texts = {}) {
  const calls = [];
  const settings = { enabled: true, level: 'pr', autopilot: false, concurrency: 1, dailyJobs: 5, folders: { '/in/settings': {} } };
  const engine = {
    state: () => ({ projectId: 'p1', settings, paused: false, running: 0, startedToday: 0, quota: null, marks: [], jobs: [] }),
    workItems: async (...args) => {
      calls.push(['workItems', ...args]);
      return [{ key: 'issue:3', source: 'issue', id: '3', title: 'An issue', body: 'THE BODY', provenance: { trusted: false, labeledBy: 'sentry[bot]' } }];
    },
    saveSettings: (...args) => {
      calls.push(['saveSettings', ...args]);
      return { ok: true, settings };
    },
    preflight: async (...args) => {
      calls.push(['preflight', ...args]);
      return { ok: true, local: false, maxLevel: 'pr', repo: 'a/b', items: [] };
    },
    readFile: (...args) => {
      calls.push(['readFile', ...args]);
      return texts[args[2]] ?? null;
    },
  };
  const files = {
    list: (...args) => {
      calls.push(['list', ...args]);
      return ['spec.md', 'round-1/checks.md'];
    },
  };
  const unbind = bindRemoteFactory({ engine, files, projectIds: () => ['p1'], projectFolders: () => ['/home/me/repo'] });
  t.after(unbind);
  const handlers = { 'factory-models': { fn: async (_event, ...args) => ({ models: [], args }) } };
  return { api: createRemoteApi({ getHandler: (channel) => handlers[channel] }), calls, settings };
}

test('a phone lists the work the factory could take, without the text stages read', async (t) => {
  const { api, calls } = setup(t);
  const { result } = await api.call('get-factory-work-items', ['p1', 'issue']);
  assert.deepEqual(result, [{ key: 'issue:3', source: 'issue', id: '3', title: 'An issue', provenance: { trusted: false, labeledBy: 'sentry[bot]' } }]);
  assert.deepEqual(calls, [['workItems', 'p1', 'issue']]);
  assert.equal((await api.call('get-factory-work-items', ['p1', 'story'])).error, 'Wrong parameter 2 for get-factory-work-items');
  assert.equal((await api.call('get-factory-work-items', ['p1'])).error, 'Wrong parameter 2 for get-factory-work-items');
  assert.deepEqual(await api.call('get-factory-work-items', ['nope', 'plan']), { result: { error: 'There is no such project.' } });
});

test('a phone saves the settings of the form, and the engine answers with what it kept', async (t) => {
  const { api, calls } = setup(t);
  const patch = {
    defaultFolder: '',
    folders: { '/home/me/repo': { checkCommand: 'npm test', setupCommand: '', baseBranch: 'main', protectedPaths: ['docs/**'], commitStyle: 'conventional', worktreeGraph: true, leaveLockFilesOut: false, askOnTestRemoval: false, screenshotCommand: 'npm run shots' } },
    issueLabel: 'factory',
    trustedBots: ['sentry[bot]'],
    concurrency: 2,
    maxConcurrency: 8,
    resources: { maxLoadPerCpu: 0.9, minFreeMemoryMb: 1024 },
    gantt: false,
    maxRounds: 3,
    dailyJobs: 5,
    quotaPausePercent: 80,
    runWithoutQuota: false,
    hours: null,
    models: { intake: 'opus', spec: 'opus', build: 'sonnet', approve: 'opus' },
    providers: { build: 'codex', review: 'claude' },
    providerModels: { build: 'gpt-5.5' },
    budgets: { judgeUsd: 2, buildUsd: 10 },
  };
  const reply = await api.call('save-factory-settings', ['p1', patch]);
  assert.equal(reply.result.ok, true);
  assert.deepEqual(calls, [['saveSettings', 'p1', patch]]);
  calls.length = 0;
  await api.call('save-factory-settings', ['p1', { hours: { from: 9, to: 18 } }]);
  await api.call('save-factory-settings', ['p1', {}]);
  assert.equal(calls.length, 2);
  assert.deepEqual(await api.call('save-factory-settings', ['nope', {}]), { result: { error: 'There is no such project.' } });
});

test('a phone saves no consent, no level of autonomy, no pause, and no value the form cannot hold', async (t) => {
  const { api, calls } = setup(t);
  const folder = (over) => ({ folders: { '/home/me/repo': { checkCommand: 'npm test', ...over } } });
  const bad = [
    { enabled: true },
    { enabledAt: '2026-12-20T10:00:00.000Z' },
    { mergeConsentAt: '2026-12-20T10:00:00.000Z' },
    { autopilotConsentAt: 'x' },
    { unprotectedConsentAt: 'x' },
    { autonomy: 'merge' },
    { level: 'merge' },
    { autopilot: true },
    { paused: false },
    { pausedWhy: 'x' },
    { seenAt: 'x' },
    { failedInARow: 0 },
    { providerConsents: { codex: 'x' } },
    { opencodeOffered: true },
    { concurrency: '2' },
    { concurrency: null },
    { concurrency: 1e10 },
    { maxRounds: [] },
    { gantt: 'no' },
    { runWithoutQuota: 1 },
    { issueLabel: 'x'.repeat(101) },
    { issueLabel: 5 },
    { trustedBots: 'a,b' },
    { trustedBots: [''] },
    { trustedBots: new Array(201).fill('a') },
    { defaultFolder: 5 },
    { defaultFolder: 'x'.repeat(4097) },
    { resources: { maxLoadPerCpu: 1, extra: 1 } },
    { resources: { maxLoadPerCpu: 'a' } },
    { hours: { from: 9 } },
    { hours: { from: 9, to: 'x' } },
    { hours: 9 },
    { models: { intake: 'gpt' } },
    { models: { other: 'opus' } },
    { providers: { build: 'gemini' } },
    { providers: { plan: 'claude' } },
    { providerModels: { build: 5 } },
    { providerModels: { build: 'm'.repeat(201) } },
    { budgets: { judgeUsd: 2, extra: 1 } },
    { budgets: [] },
    folder({ commitStyle: 'loose' }),
    folder({ worktreeGraph: 'yes' }),
    folder({ leaveLockFilesOut: 'yes' }),
    folder({ askOnTestRemoval: 1 }),
    folder({ protectedPaths: 'docs' }),
    folder({ extra: 1 }),
    folder({ checkCommand: 5 }),
    folder({ checkCommand: 'x'.repeat(10001) }),
    { folders: [] },
    { folders: { '': {} } },
    { folders: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`/f${i}`, {}])) },
    { extra: 1 },
  ];
  for (const patch of bad) {
    const reply = await api.call('save-factory-settings', ['p1', patch]);
    assert.equal(reply.error, 'Wrong parameter 2 for save-factory-settings', JSON.stringify(patch).slice(0, 100));
  }
  for (const patch of [null, 'x', [], 5]) assert.equal((await api.call('save-factory-settings', ['p1', patch])).error, 'Wrong parameter 2 for save-factory-settings');
  assert.deepEqual(calls, []);
});

test('a phone checks only the folders the project has', async (t) => {
  const { api, calls } = setup(t);
  assert.equal((await api.call('factory-preflight', ['p1', '/home/me/repo'])).result.maxLevel, 'pr');
  assert.deepEqual(
    calls.map(([name, , folder]) => [name, folder]),
    [['preflight', '/home/me/repo']],
  );
  calls.length = 0;
  // A folder only the settings hold is not the project's: saving one there does not make it checkable.
  for (const folder of ['/etc', '/in/settings']) assert.deepEqual(await api.call('factory-preflight', ['p1', folder]), { result: { error: "That folder is not one of the project's folders." } });
  assert.equal((await api.call('factory-preflight', ['p1', ''])).error, 'Wrong parameter 2 for factory-preflight');
  assert.equal((await api.call('factory-preflight', ['p1', '/'.padEnd(4098, 'a')])).error, 'Wrong parameter 2 for factory-preflight');
  assert.deepEqual(await api.call('factory-preflight', ['nope', '/home/me/repo']), { result: { error: 'There is no such project.' } });
  assert.deepEqual(calls, []);
});

test('a phone reads the files of a job: the names, then one text, cut when it is long', async (t) => {
  const long = `${'a'.repeat(1_000_001)}`;
  const { api } = setup(t, { 'spec.md': 'the spec', 'build.log': 'one\ntwo\nthree\nfour', 'big.log': long, 'one-line.log': 'abcdefghij' });
  assert.deepEqual(await api.call('read-factory-job-file', ['p1', '1-add-thing', '']), { result: { names: ['spec.md', 'round-1/checks.md'], text: null } });
  assert.deepEqual(await api.call('read-factory-job-file', ['p1', '1-add-thing', 'spec.md']), { result: { names: ['spec.md', 'round-1/checks.md'], text: 'the spec' } });
  assert.deepEqual(await api.call('read-factory-job-file', ['p1', '1-add-thing', 'missing.md']), { result: { names: ['spec.md', 'round-1/checks.md'], text: null } });
  // The tail starts at a whole line.
  assert.deepEqual((await api.call('read-factory-job-file', ['p1', 'j', 'build.log', { tail: 12 }])).result.text, 'three\nfour');
  assert.equal((await api.call('read-factory-job-file', ['p1', 'j', 'build.log', { tail: 12 }])).result.truncated, true);
  assert.equal((await api.call('read-factory-job-file', ['p1', 'j', 'one-line.log', { tail: 4 }])).result.text, 'ghij');
  assert.equal('truncated' in (await api.call('read-factory-job-file', ['p1', 'j', 'build.log', { tail: 1000 }])).result, false);
  const whole = (await api.call('read-factory-job-file', ['p1', 'j', 'big.log'])).result;
  assert.equal(whole.text.length, 1_000_000);
  assert.equal(whole.truncated, true);
  // The most a tail may ask for is the cap of a whole read, and it is the end of the file.
  const end = (await api.call('read-factory-job-file', ['p1', 'j', 'big.log', { tail: 1_000_000 }])).result;
  assert.equal(end.text.length, 1_000_000);
  assert.equal(end.truncated, true);
});

test("a phone names a job and a file that cannot leave the job's folder, and a tail that makes sense", async (t) => {
  const { api } = setup(t);
  const asked = (...params) => api.call('read-factory-job-file', ['p1', ...params]);
  assert.equal((await asked('../x', 'spec.md')).error, 'Wrong parameter 2 for read-factory-job-file');
  assert.equal((await asked('a/b', 'spec.md')).error, 'Wrong parameter 2 for read-factory-job-file');
  assert.equal((await asked('', 'spec.md')).error, 'Wrong parameter 2 for read-factory-job-file');
  for (const name of ['../spec.md', '/etc/passwd', 'a/b/c.md', 'spec.txt', 'Spec.md', 'x'.repeat(201), 5]) {
    assert.equal((await asked('j', name)).error, 'Wrong parameter 3 for read-factory-job-file', String(name));
  }
  for (const options of [{ tail: 'x' }, { tail: 1e10 }, { tail: 1_000_001 }, { tail: 0 }, { tail: -1 }, { tail: -5 }, { tail: 0.5 }, { other: 1 }, 5, []]) assert.equal((await asked('j', 'spec.md', options)).error, 'Wrong parameter 4 for read-factory-job-file', JSON.stringify(options));
  assert.deepEqual(await api.call('read-factory-job-file', ['nope', 'j', 'spec.md']), { result: { error: 'There is no such project.' } });
});

test("the model list of OpenRouter goes to the tab's handler, with its options checked", async (t) => {
  const { api } = setup(t);
  assert.deepEqual((await api.call('factory-models', ['openrouter'])).result.args, ['openrouter']);
  assert.deepEqual((await api.call('factory-models', ['openrouter', { refresh: true }])).result.args, ['openrouter', { refresh: true }]);
  assert.equal((await api.call('factory-models', ['openai'])).error, 'Wrong parameter 1 for factory-models');
  assert.equal((await api.call('factory-models', ['openrouter', { refresh: 'yes' }])).error, 'Wrong parameter 2 for factory-models');
  assert.equal((await api.call('factory-models', ['openrouter', { other: true }])).error, 'Wrong parameter 2 for factory-models');
});

test('a phone saves no default folder and no folder settings outside the project, but keeps those the settings already hold', async (t) => {
  const { api, calls, settings } = setup(t);
  const outside = { error: "That folder is not one of the project's folders." };
  assert.deepEqual(await api.call('save-factory-settings', ['p1', { defaultFolder: '/etc' }]), { result: outside });
  assert.deepEqual(await api.call('save-factory-settings', ['p1', { folders: { '/etc': { checkCommand: 'echo hi' } } }]), { result: outside });
  assert.deepEqual(await api.call('save-factory-settings', ['p1', { defaultFolder: '/home/me/repo', folders: { '/home/me/repo': {}, '/etc': {} } }]), { result: outside });
  assert.deepEqual(calls, []);
  // The project's folder, none, and what the settings already hold are kept as they are.
  settings.defaultFolder = '/old/repo';
  for (const patch of [{ defaultFolder: '/home/me/repo' }, { defaultFolder: '' }, { defaultFolder: '/old/repo' }, { folders: { '/in/settings': {} } }, { folders: {} }, {}]) {
    assert.equal((await api.call('save-factory-settings', ['p1', patch])).result.ok, true, JSON.stringify(patch));
  }
  assert.equal(calls.length, 6);
});
