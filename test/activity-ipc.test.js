// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Activity tab and the settings ask of the main process
// (src/main/activity/ipc.ts): every argument is checked by hand.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const { at, call, commit } = require('../testing/activity-rig');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { ActivityService } = require(paths.file('src/main/activity/service'));
const { registerActivity, searchOf, timeOf } = require(paths.file('src/main/activity/ipc'));

const APP = '/Users/demo/app';
let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'activity-ipc-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function setup({ name = 'Demo app', where } = {}) {
  const clock = { now: Date.UTC(2026, 11, 20) };
  const running = new Set();
  const db = { listProjects: () => [{ id: 'p1', root: APP }], getAllMeta: () => new Map(), getMeta: () => null, getCachedSessionInfo: () => null };
  const service = new ActivityService({ database: memoryDatabase(), db, todosOf: () => [], progress: () => null });
  commit(service.store, { sessionId: 's1', projectPath: APP, title: 'First' }, [call('a', at(1, 10), 'Bash', 'npm test'), call('b', at(1, 11), 'Read', '/Users/demo/app/a.ts')]);
  const calls = { readAgain: 0, changed: [], asked: [], launches: [] };
  const deps = {
    service,
    projectOf: (id) => (id === 'p1' ? { id, name, folders: [APP] } : null),
    readAgain: () => {
      calls.readAgain++;
    },
    changed: (id) => {
      calls.changed.push(id);
    },
    review: {
      launcher: {
        launch: async (request) => {
          calls.launches.push(request);
          running.add(`review-${calls.launches.length}`);
          return { sessionId: `review-${calls.launches.length}` };
        },
      },
      placeOf: () => ({ target: { projectPath: APP } }),
      settingsFor: () => ({ agentSessions: true }),
      now: () => new Date(clock.now),
      newId: () => `r${calls.launches.length + 1}`,
      isRunning: async (sessionId) => running.has(sessionId),
    },
    history: {
      appVersion: '1.0.0',
      now: () => new Date(Date.UTC(2026, 11, 20, 12)),
      prdOf: () => ({ brief: 'Brief', phases: [], todos: [], specs: [] }),
      originOf: () => ({ startedBy: 'you', firstPrompt: null }),
    },
    askWhere: async (event, suggested) => {
      calls.asked.push([event, suggested]);
      return where === undefined ? path.join(dir, suggested) : where;
    },
  };
  const ipc = fakeIpc();
  registerActivity(ipc.ipcMain, wrappers, deps);
  return { ...ipc, deps, calls, service, clock, running };
}

test('a time is an ISO one, or nothing', () => {
  assert.equal(timeOf('2026-12-01T10:00:00+01:00'), '2026-12-01T09:00:00.000Z');
  assert.equal(timeOf('2026-12-01'), '2026-12-01T00:00:00.000Z');
  for (const value of ['not a time', '', 5, null, undefined, {}]) assert.equal(timeOf(value), undefined, String(value));
});

test('a search keeps what is understood and leaves out the rest', () => {
  assert.deepEqual(
    searchOf({
      text: '  npm  ',
      tool: 'Bash',
      sessionId: 's1',
      state: 'error',
      since: '2026-12-01',
      until: 'junk',
      after: 7,
      limit: 50,
      extra: 'x',
    }),
    { text: 'npm', tool: 'Bash', sessionId: 's1', state: 'error', since: '2026-12-01T00:00:00.000Z', after: 7, limit: 50 },
  );
  assert.deepEqual(searchOf({ text: '   ', tool: 5, state: 'weird', after: 0, limit: 1.5 }), {});
  assert.deepEqual(searchOf({ after: -3, limit: '5' }), {});
  for (const raw of [null, undefined, 'text', [1], 7]) assert.deepEqual(searchOf(raw), {});
  const signal = { kind: 'retried', subject: ' npm test ' };
  assert.deepEqual(searchOf({ signal: { ...signal, count: 3 } }), { signal });
  for (const wrong of [null, 'retried', { kind: 'retried' }, { kind: 'nope', subject: 'x' }, { subject: 'x' }]) assert.deepEqual(searchOf({ signal: wrong }), {});
  for (const state of ['open', 'ok', 'error', 'stopped']) assert.equal(searchOf({ state }).state, state);
});

test('every handler is registered', () => {
  const { handlers } = setup();
  assert.deepEqual([...handlers.keys()].sort(), ['download-history', 'get-activity', 'get-activity-memory', 'get-activity-settings', 'restore-memory', 'review-activity', 'save-activity-setting', 'search-activity', 'start-memory-update']);
});

test('a project that is not there, or not a string, gets an error', async () => {
  const { invoke } = setup();
  for (const channel of ['get-activity', 'search-activity', 'get-activity-settings', 'save-activity-setting', 'review-activity', 'download-history', 'get-activity-memory', 'start-memory-update', 'restore-memory']) {
    assert.deepEqual(await invoke(channel, 'nope'), { error: 'There is no such project.' }, channel);
    assert.deepEqual(await invoke(channel, 7), { error: 'There is no such project.' }, channel);
    assert.deepEqual(await invoke(channel), { error: 'There is no such project.' }, channel);
  }
});

test('the overview is asked for a project, from a day on when one is given', async () => {
  const { invoke } = setup();
  assert.equal((await invoke('get-activity', 'p1')).totals.actions, 2);
  assert.equal((await invoke('get-activity', 'p1', { since: at(2) })).totals.actions, 0);
  assert.equal((await invoke('get-activity', 'p1', { since: 'junk' })).totals.actions, 2);
  assert.equal((await invoke('get-activity', 'p1', 'text')).totals.actions, 2);
});

test('a search is checked, then answered for the project', async () => {
  const { invoke } = setup();
  assert.equal((await invoke('search-activity', 'p1', { text: 'npm' })).actions.length, 1);
  assert.equal((await invoke('search-activity', 'p1', { tool: 'Bash', state: 'weird', limit: 'many' })).actions.length, 1);
  assert.equal((await invoke('search-activity', 'p1', null)).actions.length, 2);
});

test('the settings are read, and saved one at a time', async () => {
  const { invoke, calls } = setup();
  assert.deepEqual(await invoke('get-activity-settings', 'p1'), { index: true, cost: true, output: true, view: true, review: true, memory: false });
  assert.deepEqual(await invoke('save-activity-setting', 'p1', 'cost', false), { index: true, cost: false, output: true, view: true, review: true, memory: false });
  assert.deepEqual(calls.changed, ['p1']);
  assert.equal(calls.readAgain, 0);
  assert.deepEqual(await invoke('save-activity-setting', 'p1', 'nope', true), { error: 'This is not a setting of the activity.' });
  assert.deepEqual(await invoke('save-activity-setting', 'p1', 5, true), { error: 'This is not a setting of the activity.' });
  assert.deepEqual(calls.changed, ['p1']);
  // Anything but `true` turns it off.
  assert.equal((await invoke('save-activity-setting', 'p1', 'view', 'on')).view, false);
});

test('turning the index off deletes what it holds, and on reads the transcripts again', async () => {
  const { invoke, calls, service } = setup();
  assert.equal((await invoke('save-activity-setting', 'p1', 'index', false)).index, false);
  assert.deepEqual(service.sessionsOf('p1'), []);
  assert.equal(calls.readAgain, 0);
  assert.equal((await invoke('save-activity-setting', 'p1', 'index', true)).index, true);
  assert.equal(calls.readAgain, 1);
  assert.deepEqual(calls.changed, ['p1', 'p1']);
});

test('a review is started for the project, and the pages hear of it only when it started', async () => {
  const { invoke, calls, service, clock } = setup();
  assert.deepEqual(await invoke('review-activity', 'p1'), { sessionId: 'review-1' });
  assert.deepEqual(calls.changed, ['p1']);
  assert.equal(service.store.reviews('p1').length, 1);
  service.saveSetting('p1', 'review', 'off');
  clock.now += 3 * 60_000;
  assert.match((await invoke('review-activity', 'p1')).error, /Turn on the review/);
  assert.deepEqual(calls.changed, ['p1']);
});

test('a review asked for twice, together or within two minutes while it runs, is one', async () => {
  const { invoke, calls, clock, running } = setup();
  const both = await Promise.all([invoke('review-activity', 'p1'), invoke('review-activity', 'p1')]);
  assert.deepEqual(both, [{ sessionId: 'review-1' }, { sessionId: 'review-1' }]);
  clock.now += 2 * 60_000;
  assert.deepEqual(await invoke('review-activity', 'p1'), { sessionId: 'review-1' });
  assert.equal(calls.launches.length, 1);
  // Past the two minutes it is a new one.
  clock.now += 1;
  assert.deepEqual(await invoke('review-activity', 'p1'), { sessionId: 'review-2' });
  // So it is when the last one runs no more.
  running.clear();
  assert.deepEqual(await invoke('review-activity', 'p1'), { sessionId: 'review-3' });
  assert.equal(calls.launches.length, 3);
});

test('the history is asked for with what was chosen, and written where the user said', async () => {
  const { handlers, calls } = setup();
  const event = { sender: { id: 9 } };
  const answer = await handlers.get('download-history')(event, 'p1', { sections: ['summary', 'nonsense', 'legend', 5], since: '2026-12-01', until: 'x' });
  assert.deepEqual(calls.asked, [[event, 'Demo-app-history-2026-12-20.md']]);
  assert.deepEqual(answer, { saved: path.join(dir, 'Demo-app-history-2026-12-20.md') });
  const text = fs.readFileSync(answer.saved, 'utf8');
  assert.match(text, /^# History of Demo app/);
  assert.match(text, /from 2026-12-01 to 2026-12-20/);
  assert.match(text, /## Summary/);
  assert.match(text, /## Legend/);
  assert.ok(!text.includes('## PRD'));
  assert.deepEqual(fs.readdirSync(dir), ['Demo-app-history-2026-12-20.md']);
});

test('nothing chosen is told, and a dialog that was closed saves nothing', async () => {
  const { invoke } = setup();
  assert.deepEqual(await invoke('download-history', 'p1', { sections: ['nonsense'] }), { error: 'Choose at least one thing to download.' });
  assert.deepEqual(await invoke('download-history', 'p1', { sections: [] }), { error: 'Choose at least one thing to download.' });
  assert.deepEqual(await invoke('download-history', 'p1', 'text'), { error: 'Choose at least one thing to download.' });
  assert.deepEqual(await invoke('download-history', 'p1'), { error: 'Choose at least one thing to download.' });
  const closed = setup({ where: null });
  assert.deepEqual(await closed.invoke('download-history', 'p1', { sections: ['legend'] }), { canceled: true });
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("the name of the file is made of the letters and numbers of the project's", async () => {
  const names = async (name) => {
    const made = setup({ name });
    await made.invoke('download-history', 'p1', { sections: ['legend'] });
    return made.calls.asked[0][1];
  };
  assert.equal(await names('Café / Münch & Co.'), 'Café-Münch-Co-history-2026-12-20.md');
  assert.equal(await names('***'), 'project-history-2026-12-20.md');
});

test('a history that could not be written whole is not left there', async () => {
  const broken = setup();
  broken.deps.history.prdOf = () => {
    throw new Error('the plan could not be read');
  };
  const answer = await broken.invoke('download-history', 'p1', { sections: ['prd'] });
  assert.deepEqual(answer, { error: 'The history was not saved: the plan could not be read' });
  assert.deepEqual(fs.readdirSync(dir), []);
  // The place cannot be written to: nothing was there, and nothing stays.
  const cannot = setup({ where: path.join(dir, 'missing-folder', 'history.md') });
  assert.match((await cannot.invoke('download-history', 'p1', { sections: ['legend'] })).error, /^The history was not saved: /);
  // The name is a folder: the file is written, and cannot take its place.
  const folder = path.join(dir, 'taken');
  fs.mkdirSync(folder);
  const taken = setup({ where: folder });
  assert.match((await taken.invoke('download-history', 'p1', { sections: ['legend'] })).error, /^The history was not saved: /);
  assert.deepEqual(fs.readdirSync(dir), ['taken']);
});
