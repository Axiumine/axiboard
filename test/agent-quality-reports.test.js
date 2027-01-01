// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// done_when and the note of a session back from Later (src/main/agents/quality/report.ts, goal-reports.ts, resume.ts
// and hooks.ts): what Axiboard saw is kept apart from what the session says, and only for the session asked about.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { qualityWorld } = require('./helpers/agent-quality-world');
const paths = require('../testing/paths');

const { withDoneWhen, seenOf } = require(paths.file('src/main/agents/quality/report.ts'));
const { resumeNoteOf, lastSentenceOf } = require(paths.file('src/main/agents/quality/resume.ts'));
const { withGoalReports } = require(paths.file('src/main/agents/quality/goal-reports.ts'));
const { qualityHooks, connectQuality } = require(paths.file('src/main/agents/quality/hooks.ts'));
const { ActivityStore } = require(paths.file('src/main/activity/store.ts'));
const { SessionPullRequests } = require(paths.file('src/main/session-pull-requests.ts'));

test('the condition goes at the end of the prompt, and only when there is one', () => {
  assert.equal(withDoneWhen('Fix it', undefined), 'Fix it');
  assert.equal(withDoneWhen('Fix it', '  '), 'Fix it');
  assert.match(withDoneWhen('Fix it', ' tests pass '), /^Fix it\n\nDone when: tests pass\nWork until this holds/);
});

function activity() {
  const w = qualityWorld();
  const store = new ActivityStore(w.database);
  const pulls = new SessionPullRequests(w.database);
  let calls = 0;
  const call = (tool, target, state, minute) => {
    const id = `c${++calls}`;
    const at = new Date(Date.UTC(2026, 0, 1, 0, minute ?? calls)).toISOString();
    return [{ kind: 'call', id, at, tool, targets: [target], agent: null }, ...(state ? [{ kind: 'result', id, at, state }] : [])];
  };
  const record = (sessionId, events) => {
    const cursor = store.open(`/t/${sessionId}`, { sessionId, agent: null, head: 'h', size: 1000 });
    store.commit({ ...cursor, offset: cursor.offset + 1, stamp: 's', state: 'null' }, { sessionId, cli: 'claude', projectPath: '/p', title: 't' }, events);
  };
  return { ...w, pulls, call, record };
}

test('what Axiboard saw: the last commands with their outcome, the files and the pull requests of that session alone', () => {
  const w = activity();
  w.record('s1', [
    ...Array.from({ length: 16 }, (_, n) => w.call('Bash', `old ${n}`, 'ok')).flat(),
    ...w.call('PowerShell', 'Get-Item', 'error'),
    ...w.call('Bash', 'npm test', null),
    ...w.call('Edit', '/p/a.ts', 'ok'),
    ...w.call('Write', '/p/b.ts', 'ok'),
    ...w.call('Read', '/p/secret.ts', 'ok'),
    ...w.call('NotebookEdit', '/p/n.ipynb', 'ok'),
    ...w.call('Edit', '/p/a.ts', 'ok'),
    ...w.call('Edit', '', 'ok'),
  ]);
  w.record('s2', w.call('Bash', 'other session', 'ok'));
  w.pulls.link('s1', 'https://github.com/o/shop/pull/1');
  w.pulls.link('s1', 'https://github.com/o/shop/pull/2');
  w.pulls.link('s1', 'https://github.com/o/shop/pull/3');
  w.pulls.unlink('s1', 'https://github.com/o/shop/pull/3');
  w.database.prepare("INSERT INTO session_pull_request_states (url, state, title, isDraft, readAt) VALUES (?, 'MERGED', 't', 0, 1)").run('https://github.com/o/shop/pull/1');
  const seen = seenOf(w.database, 's1');
  assert.equal(seen.commands.length, 15);
  assert.deepEqual(
    seen.commands.slice(-2).map((one) => ({ ...one })),
    [
      { command: 'Get-Item', outcome: 'error' },
      { command: 'npm test', outcome: 'not finished' },
    ],
  );
  assert.ok(!seen.commands.some((one) => one.command === 'old 0' || one.command === 'other session'));
  assert.deepEqual(seen.files, ['/p/a.ts', '/p/n.ipynb', '/p/b.ts']);
  assert.deepEqual(
    seen.pullRequests.map((one) => ({ ...one })),
    [
      { url: 'https://github.com/o/shop/pull/1', state: 'MERGED' },
      { url: 'https://github.com/o/shop/pull/2', state: 'unknown' },
    ],
  );
  assert.deepEqual(seenOf(w.database, 'none'), { commands: [], files: [], pullRequests: [] });
});

test('the note of a session back from Later: the user’s line, the last sentence, six files and no model', async () => {
  const w = activity();
  w.record('s1', Array.from({ length: 8 }, (_, n) => w.call('Edit', `/p/${n}.ts`, 'ok')).flat());
  w.store.setResumeNote('s1', 'p1', 'look at the CI');
  const asked = [];
  const deps = {
    store: w.store,
    db: w.database,
    lastAnswer: async (id) => {
      asked.push(id);
      return 'First thing. Then this!   Shall I\ngo on?';
    },
  };
  assert.equal(await resumeNoteOf(deps, 5), null);
  assert.equal(await resumeNoteOf(deps, 'other'), null);
  assert.deepEqual(asked, []);
  const note = await resumeNoteOf(deps, 's1');
  assert.deepEqual([note.note, note.lastSentence, note.files.length, note.pullRequests], ['look at the CI', 'Shall I go on?', 6, []]);
});

test('a long last sentence keeps its end, and no answer gives none', () => {
  assert.equal(lastSentenceOf(''), '');
  const long = lastSentenceOf(`${'a'.repeat(300)} end`);
  assert.equal(long.length, 241);
  assert.ok(long.startsWith('…') && long.endsWith(' end'));
});

test('before anything is connected nothing is asked of anybody', async () => {
  assert.equal(await qualityHooks.landingRefusal({ projectId: 'p', folder: '/f', commit: 'c' }), null);
  assert.equal(qualityHooks.projectAgent('p', 'fixer'), null);
  assert.equal(qualityHooks.factoryText('p', 'code'), '');
  qualityHooks.goalSet('s', 'x');
  qualityHooks.backFromLater('s', 'n');
  assert.equal(await qualityHooks.goalReport('s'), null);
});

test('a wait or a read of a session with a condition answers its report beside the answer', async () => {
  const asked = [];
  connectQuality({
    goalReport: async (id) => {
      asked.push(id);
      return id === 'plain' ? null : { sessionId: id };
    },
  });
  const answers = {
    read_session: { ok: true, value: { text: 'read' } },
    wait_for_sessions: { ok: true, value: { done: [{ sessionId: 'a' }, { sessionId: 'plain' }, { sessionId: 'b' }] } },
    list_sessions: { ok: true, value: { done: [{ sessionId: 'a' }] } },
    refused: { ok: false, error: 'no' },
    text: { ok: true, text: 'only words' },
  };
  const seen = [];
  const core = {
    name: 'core',
    call: async (caller, name, args, context) => {
      seen.push([caller, args, context]);
      return answers[name];
    },
  };
  const control = withGoalReports(core);
  const context = { signal: new AbortController().signal };
  assert.deepEqual(await control.call('me', 'read_session', { sessionId: 'a' }, context), { ok: true, value: { text: 'read', reports: [{ sessionId: 'a' }] } });
  assert.deepEqual(seen[0], ['me', { sessionId: 'a' }, context]);
  assert.deepEqual((await control.call('me', 'wait_for_sessions', {})).value.reports, [{ sessionId: 'a' }, { sessionId: 'b' }]);
  asked.length = 0;
  for (const name of ['list_sessions', 'refused', 'text']) assert.equal(await control.call('me', name, {}), answers[name]);
  assert.equal(await control.call('me', 'read_session', { sessionId: 'plain' }), answers.read_session);
  assert.deepEqual(asked, ['plain']);
  // What the core has of its own is still read from it.
  core.name = 'changed';
  assert.equal(control.name, 'changed');
});
