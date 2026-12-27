// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The history of a project, as the file the user downloads (src/main/activity/history.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { at, call, commit, result, usage } = require('../testing/activity-rig');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { ActivityService } = require(paths.file('src/main/activity/service'));
const { allowedSections, historyText } = require(paths.file('src/main/activity/history'));
const { PRICES_READ } = require(paths.file('src/main/activity/pricing'));

const APP = '/Users/demo/app';
const PROJECT = { id: 'p1', name: 'Demo app', folders: [APP] };
const ALL = ['prd', 'summary', 'signals', 'reviews', 'sessions', 'prompts', 'changes', 'timeline', 'legend'];

function setup({ todos = [] } = {}) {
  const db = {
    listProjects: () => [{ id: 'p1', root: APP }],
    getAllMeta: () => new Map(),
    getMeta: () => null,
    getCachedSessionInfo: () => null,
  };
  const service = new ActivityService({ database: memoryDatabase(), db, todosOf: () => todos, progress: () => null });
  const deps = {
    service,
    appVersion: '9.9.9',
    now: () => new Date(Date.UTC(2026, 11, 20, 12, 0, 0)),
    prdOf: () => ({ brief: 'The brief', phases: [{ title: 'Phase 1: Start', done: false, items: [{ text: 'Do it', done: true }] }], todos: [], specs: [] }),
    originOf: (id) => ({ startedBy: id === 's2' ? 'a schedule' : 'you', firstPrompt: id === 's1' ? 'Please fix the build' : null }),
  };
  const seed = (sessionId, events, extra = {}) => commit(service.store, { sessionId, projectPath: APP, title: `Session ${sessionId}`, ...extra }, events);
  return { service, deps, seed };
}

async function tell(deps, request, project = PROJECT) {
  let text = '';
  for await (const part of historyText(deps, project, request)) text += part;
  return text;
}

function busy() {
  const world = setup();
  world.seed('s1', [call('a', at(1, 10), 'Bash', `cd ${APP} && npm test`), result('a', at(1, 10, 0, 5), 'error'), call('b', at(1, 10, 1), 'Edit', `${APP}/src/a.ts`), result('b', at(1, 10, 1, 1)), usage(at(1, 10), 'claude-opus-4-5', { input: 1_000_000, output: 1000 })]);
  world.seed('s2', [call('c', at(3, 9), 'Bash', 'npm test'), result('c', at(3, 9, 0, 2)), call('d', at(3, 9, 1), 'Bash', 'npm test'), result('d', at(3, 9, 1, 2)), call('e', at(3, 9, 2), 'Bash', 'npm test'), result('e', at(3, 9, 2, 2)), usage(at(3, 9), 'mystery-model', { input: 10 })], { cli: 'codex' });
  return world;
}

test('the sections the project shows: the index off leaves only the PRD and the legend, a use off leaves its own out', () => {
  const settings = (extra = {}) => ({ index: true, cost: true, output: true, view: true, review: true, ...extra });
  assert.deepEqual([...allowedSections(ALL, settings())], ALL);
  assert.deepEqual([...allowedSections(ALL, settings({ index: false }))], ['prd', 'legend']);
  assert.deepEqual(
    [...allowedSections(ALL, settings({ review: false }))],
    ALL.filter((id) => id !== 'signals' && id !== 'reviews'),
  );
  assert.deepEqual([...allowedSections(ALL, settings({ cost: false }))], ALL);
  assert.deepEqual([...allowedSections(['legend', 'summary'], settings())], ['summary', 'legend']);
});

test('the file starts with the project, the day it was written, the days it covers and its folders', async () => {
  const { deps } = busy();
  const all = await tell(deps, { sections: [] });
  assert.equal(
    all,
    ['# History of Demo app', '', 'Written on 2026-12-20 by Axiboard 9.9.9 · from the start to 2026-12-20', '', 'Folders:\n- `/Users/demo/app`', '', '> This file holds commands, paths and prompts of the project. The secrets Axiboard knows how to recognise are masked; read it before you share it.', '', ''].join('\n'),
  );
  const span = await tell(deps, { sections: [], since: at(2), until: at(5) });
  assert.match(span, /from 2026-12-02 to 2026-12-05/);
  const more = await tell(deps, { sections: [] }, { ...PROJECT, folders: [APP, '/Users/demo/docs'] });
  assert.match(more, /- `\/Users\/demo\/app`\n- `\/Users\/demo\/docs`/);
});

test('the PRD and the legend, which do not need the index', async () => {
  const { deps, service } = busy();
  service.saveSetting('p1', 'index', 'off');
  const text = await tell(deps, { sections: ALL });
  assert.match(text, /## PRD: Demo app/);
  assert.match(text, /### Context\n\nThe brief/);
  assert.ok(text.includes('## Legend'));
  assert.ok(text.includes(`at the prices read on ${PRICES_READ}`));
  assert.match(text, /What the tools answered is not here/);
  for (const part of ['## Summary', '## Signals', '## Reviews', '###  ']) assert.ok(!text.includes(part), part);
});

test('the summary: the counts, then each CLI, each model and the tools used most', async () => {
  const { deps } = busy();
  const text = await tell(deps, { sections: ['summary'] });
  assert.match(text, /## Summary\n\n2 sessions, 5 actions, 1 error, 0 subagents\./);
  assert.match(text, /\| CLI \| Sessions \| Actions \| Errors \| Tokens \| Cost on the API \|\n\|---\|---:\|---:\|---:\|---:\|---:\|\n\| Claude Code \| 1 \| 2 \| 1 \| 1 M \| \$5\.03 \|\n\| Codex \| 1 \| 3 \| 0 \| 10 \| not known \|/);
  assert.match(text, /\| Model \| Answers \| Input \| From the cache \| Output \| Cost on the API \|\n/);
  assert.match(text, /\| claude-opus-4-5 \| 1 \| 1 M \| 0 \| 1 k \| \$5\.03 \|/);
  assert.match(text, /\| mystery-model \| 1 \| 10 \| 0 \| 0 \| not known \|/);
  assert.match(text, /\| Tool \| Calls \| Errors \|\n\|---\|---:\|---:\|\n\| Bash \| 4 \| 1 \|\n\| Edit \| 1 \| 0 \|/);
});

test('the summary of a project that shows no costs has none, and of one with nothing has only the counts', async () => {
  const { deps, service } = busy();
  service.saveSetting('p1', 'cost', 'off');
  const text = await tell(deps, { sections: ['summary'] });
  assert.match(text, /\| CLI \| Sessions \| Actions \| Errors \|\n/);
  assert.ok(!text.includes('Cost on the API') && !text.includes('Model'));
  const empty = await tell(setup().deps, { sections: ['summary'] });
  assert.match(empty, /## Summary\n\n0 sessions, 0 actions, 0 errors, 0 subagents\.\n\n$/);
});

test('the summary tells twelve tools at most', async () => {
  const { deps, seed } = setup();
  seed(
    's1',
    Array.from({ length: 14 }, (_, i) => call(`t${i}`, at(1, 10, i), `Tool${String(i).padStart(2, '0')}`, '')),
  );
  const text = await tell(deps, { sections: ['summary'] });
  assert.equal(text.split('\n').filter((line) => line.startsWith('| Tool')).length, 12 + 1);
});

test('the signals, and a word when there are none', async () => {
  const { deps, seed } = setup();
  assert.match(await tell(deps, { sections: ['signals'] }), /## Signals\n\nNothing that comes back often enough to be told\./);
  seed(
    's1',
    Array.from({ length: 10 }, (_, i) => call(`r${i}`, at(1, 10, i), 'Read', `${APP}/CLAUDE.md`)),
  );
  assert.match(await tell(deps, { sections: ['signals'] }), /## Signals\n\n- `CLAUDE\.md`: read 10 times in 1 session: what is looked for there could be in the brief/);
});

test('the reviews, and a word when there are none', async () => {
  const { deps, service } = setup({
    todos: [
      { id: 't1', text: 'Make a script (review r1)', done: true },
      { id: 't2', text: 'Open one (review r1)', done: false },
    ],
  });
  assert.match(await tell(deps, { sections: ['reviews'] }), /## Reviews of the harness\n\nNone yet\./);
  service.store.addReview({ id: 'r1', projectId: 'p1', sessionId: 'rv', at: at(2), scope: { sessionIds: ['a', 'b'], until: at(2) } });
  service.store.addReview({ id: 'r2', projectId: 'p1', sessionId: 'rv2', at: at(3), scope: { sessionIds: ['a'], until: at(3) } });
  const text = await tell(deps, { sections: ['reviews'] });
  assert.match(text, /### 2026-12-03 · 1 session read\n\nNo proposal\./);
  assert.match(text, /### 2026-12-02 · 2 sessions read\n\n- \[x] Make a script\n- \[ ] Open one/);
});

test('the sessions day by day, each with what was chosen of it', async () => {
  const { deps } = busy();
  const text = await tell(deps, { sections: ['sessions', 'prompts', 'changes'] });
  assert.ok(text.indexOf('## 2026-12-01') < text.indexOf('## 2026-12-03'));
  assert.match(text, /## 2026-12-01\n\n### 10:00–10:01 · Claude Code · Session s1\n\n- Started by you\n/);
  assert.match(text, /\*\*First prompt\*\*\n\n> Please fix the build/);
  assert.match(text, /\*\*Files changed\*\*\n\n- `src\/a\.ts`/);
  assert.match(text, /- 10:00 `cd \/Users\/demo\/app && npm test` ✗ 5 s/);
  assert.match(text, /### 09:00–09:02 · Codex · Session s2\n\n- Started by a schedule/);
  assert.ok(!text.includes('**Timeline**'));
});

test('two sessions of one day are under one heading', async () => {
  const { deps, seed } = setup();
  seed('a', [call('x', at(1, 8), 'Bash', 'ls')]);
  seed('b', [call('y', at(1, 9), 'Bash', 'ls')]);
  const text = await tell(deps, { sections: ['sessions'] });
  assert.equal(text.match(/^## 2026-12-01$/gm).length, 1);
  assert.equal(text.match(/^### /gm).length, 2);
});

test('the sessions come in the order they started, whenever they ended', async () => {
  const { deps, seed } = setup();
  seed('long', [call('x', at(1, 8), 'Bash', 'ls'), call('y', at(5, 8), 'Bash', 'ls')]);
  seed('short', [call('z', at(2, 8), 'Bash', 'ls')]);
  const text = await tell(deps, { sections: ['sessions'] });
  assert.ok(text.indexOf('Session long') < text.indexOf('Session short'));
  assert.match(text, /### 08:00 – 2026-12-05 08:00 · Claude Code · Session long/);
});

test('only the days asked for are told', async () => {
  const { deps } = busy();
  const text = await tell(deps, { sections: ['sessions', 'timeline'], since: at(2) });
  assert.ok(!text.includes('Session s1') && text.includes('Session s2'));
  assert.ok(!(await tell(deps, { sections: ['sessions'], until: at(2) })).includes('Session s2'));
});

test('the whole timeline is told, however long the session', async () => {
  const { deps, seed } = setup();
  seed(
    'long',
    Array.from({ length: 620 }, (_, i) => call(`c${i}`, at(1, 10, 0, i % 60), 'Read', `${APP}/f${i}.ts`)),
  );
  const text = await tell(deps, { sections: ['timeline'] });
  assert.equal(text.split('\n').filter((line) => /^- \d\d:\d\d Read /.test(line)).length, 620);
  assert.match(text, /- 10:00 Read `f0\.ts`/);
});
