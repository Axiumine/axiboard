// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks of the agents' knowledge (src/main/agents/knowledge-ipc.ts, facts-ipc.ts): every argument of a
// page is checked, a refusal is an `{ error }`, and every change is told.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { hubWorld, ipcOf, folderWith, activityTables } = require('./helpers/agent-memory-world');

const { registerAgentKnowledge } = require(paths.file('src/main/agents/knowledge-ipc.ts'));
const { registerAgentFacts } = require(paths.file('src/main/agents/facts-ipc.ts'));

function setup(t, options) {
  const world = hubWorld(t, options);
  const knowledge = ipcOf(registerAgentKnowledge, world.hub);
  const facts = ipcOf(registerAgentFacts, world.hub);
  return { ...world, ask: knowledge.ask, askFacts: facts.ask };
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test('the memory is written, changed, decided and removed from a window, and each change is told', (t) => {
  const { ask, told, hub } = setup(t);
  const entry = ask('add-agent-memory', 'a', { text: 'one' });
  assert.equal(ask('change-agent-memory', entry.id, { text: 'two' }).text, 'two');
  const waiting = hub.memories.propose({ profileId: 'a', projectId: 'shop', sessionId: 's' }, { text: 'waiting' });
  assert.deepEqual(ask('decide-agent-memory', waiting.id, true), { ok: true });
  const listed = ask('get-agent-memory', 'a');
  assert.deepEqual([listed.entries.length, listed.used, listed.budget], [2, 10, 6000]);
  assert.deepEqual(ask('remove-agent-memory', entry.id), { ok: true });
  assert.deepEqual(told.changed, ['a', 'a', 'a', 'a']);
});

test('what a page sends wrong is refused with a reason and changes nothing', (t) => {
  const { ask, told } = setup(t);
  const entry = ask('add-agent-memory', 'a', { text: 'one' });
  const refused = [
    [['get-agent-memory', ''], /not an id/],
    [['get-agent-memory', 7], /not an id/],
    [['get-agent-memory', 'x'.repeat(201)], /not an id/],
    [['add-agent-memory', 'none', { text: 'x' }], /no such agent/],
    [['decide-agent-memory', entry.id, 'yes'], /not a yes or a no/],
    [['set-agent-skill-on', 'x', 1], /not a yes or a no/],
    [['move-agent-action', 'x', -1], /not a place/],
    [['move-agent-action', 'x', 1.5], /not a place/],
    [['move-agent-action', 'x', '0'], /not a place/],
    [['remove-agent-skill', null], /not an id/],
    [['import-agent-skills', 'a', 'all'], /not a list of skills/],
    [['import-agent-skills', 'a', Array.from({ length: 101 }, () => 'p')], /not a list of skills/],
    [['get-agent-actions', 4], /not an id/],
  ];
  for (const [call, message] of refused) assert.match(ask(...call).error, message, call[0]);
  assert.deepEqual(told.changed, ['a']);
});

test('a skill is saved, turned off, answered and removed from a window', (t) => {
  const { ask, hub, told } = setup(t);
  const saved = ask('save-agent-skill', 'a', { name: 'deploy', description: 'd', body: 'b' });
  assert.deepEqual(ask('set-agent-skill-on', saved.id, false), { ok: true });
  assert.equal(ask('get-agent-skills', 'a')[0].on, false);
  const proposal = hub.skillBook.propose('a', 's', { name: 'deploy', description: 'd', body: 'b2' }).proposal;
  assert.match(ask('decide-agent-skill', saved.id, true).error, /not the one you saw/);
  assert.deepEqual(ask('decide-agent-skill', saved.id, true, proposal), { ok: true });
  assert.equal(hub.skillBook.get(saved.id).body, 'b2');
  assert.deepEqual(ask('remove-agent-skill', saved.id), { ok: true });
  assert.deepEqual(ask('get-agent-skills', 'a'), []);
  assert.equal(told.changed.length, 4);
});

test('only what was listed is imported, all of it read before any is copied', (t) => {
  const root = folderWith(t, { 'one/SKILL.md': '---\nname: one\ndescription: first\n---\nDo one.\n', 'two/SKILL.md': '---\nname: two\ndescription: second\n---\nDo two.\n' });
  const files = ['one', 'two'].map((name) => path.join(root, name, 'SKILL.md'));
  const { ask, told } = setup(t, { more: { scan: () => files.map((file) => ({ kind: 'skill', source: 'user', file })) } });
  assert.match(ask('import-agent-skills', 'a', files).error, /cannot be copied/);
  assert.equal(ask('get-importable-skills', null).length, 2);
  assert.match(ask('import-agent-skills', 'a', [files[0], '/etc/passwd']).error, /cannot be copied/);
  assert.deepEqual(ask('get-agent-skills', 'a'), []);
  assert.deepEqual(ask('import-agent-skills', 'a', files), { ok: true, imported: 2 });
  // They wait for the user.
  assert.ok(ask('get-agent-skills', 'a').every((one) => !one.on && one.proposal));
  assert.deepEqual(told.changed, ['a']);
  assert.equal(ask('get-importable-skills', 'shop').length, 2);
});

test('actions are saved, ordered, listed and removed from a window', (t) => {
  const { ask } = setup(t);
  const first = ask('save-agent-action', 'a', { name: 'One', prompt: 'p' });
  const second = ask('save-agent-action', 'a', { name: 'Two', prompt: 'p' });
  assert.deepEqual(ask('move-agent-action', second.id, 0), { ok: true });
  assert.deepEqual(
    ask('get-agent-actions', 'a').map((one) => one.name),
    ['Two', 'One'],
  );
  assert.deepEqual(ask('remove-agent-action', first.id), { ok: true });
  assert.equal(ask('get-agent-actions', undefined).length, 1);
});

test('the repositories are told without their folders, and a memory is checked and verified', async (t) => {
  const { ask, askFacts, told, folder } = setup(t);
  assert.deepEqual(plain(await askFacts('get-agent-repositories')), [{ key: folder, name: path.basename(folder), projectIds: ['shop'] }]);
  const entry = ask('add-agent-memory', 'a', { text: 'see ./a.ts', projectId: 'shop' });
  told.changed.length = 0;
  assert.deepEqual(await askFacts('check-agent-memory', 'a'), { changed: 1 });
  assert.deepEqual(await askFacts('check-agent-memory', 'a'), { changed: 0 });
  assert.deepEqual(told.changed, ['a']);
  assert.deepEqual(await askFacts('verify-agent-memory', entry.id, 'yes'), { ok: true, stale: 'file not found: ./a.ts' });
  assert.deepEqual(await askFacts('verify-agent-memory', entry.id, true), { ok: true, stale: '' });
  assert.match((await askFacts('check-agent-memory', 'none')).error, /no such agent/);
  assert.match((await askFacts('verify-agent-memory', 9, false)).error, /not a text/);
  assert.match((await askFacts('check-agent-memory', '')).error, /not an id/);
  assert.match((await askFacts('check-agent-memory', 'x'.repeat(201))).error, /not a text/);
});

test('a memory moves to a file only with the text the window saw', async (t) => {
  const { ask, askFacts, told, folder } = setup(t, { files: { 'CLAUDE.md': '# Shop\n' } });
  const entry = ask('add-agent-memory', 'a', { text: 'note', projectId: 'shop' });
  told.changed.length = 0;
  const preview = await askFacts('get-agent-memory-move', entry.id, undefined);
  assert.equal(preview.before, '# Shop\n');
  assert.equal((await askFacts('get-agent-memory-move', entry.id, null)).file, preview.file);
  assert.equal((await askFacts('get-agent-memory-move', entry.id, preview.file)).after, preview.after);
  assert.match((await askFacts('get-agent-memory-move', entry.id, 'x'.repeat(4097))).error, /not a text/);
  assert.match((await askFacts('move-agent-memory', entry.id, '/etc/hosts', '')).error, /no folder/);
  assert.match((await askFacts('move-agent-memory', entry.id, preview.file, 'other')).error, /changed since/);
  assert.match((await askFacts('move-agent-memory', entry.id, preview.file)).error, /not a text/);
  assert.deepEqual(told.changed, []);
  assert.deepEqual(await askFacts('move-agent-memory', entry.id, preview.file, preview.before), { ok: true });
  assert.equal(fs.readFileSync(path.join(folder, 'CLAUDE.md'), 'utf8'), preview.after);
  assert.deepEqual(told.changed, ['a']);
});

test('the learnings and the invalid references are asked from a window, and a note is proposed only of what is counted', async (t) => {
  const { askFacts, told } = setup(t, { files: { 'CLAUDE.md': 'see ./gone.ts' } });
  assert.deepEqual(await askFacts('get-agent-learnings', 'a'), []);
  assert.match((await askFacts('propose-agent-note', 'a', { projectId: 'shop', kind: 'retried', subject: 'x' })).error, /not counted/);
  assert.match((await askFacts('propose-agent-note', 'a', null)).error, /not counted/);
  assert.deepEqual(told.changed, []);
  assert.equal((await askFacts('get-invalid-references', 'shop'))[0].text, 'file not found: ./gone.ts');
  assert.match((await askFacts('get-invalid-references', null)).error, /not a text/);
});

test('a note that is proposed is told to the windows', async (t) => {
  const { askFacts, told, db, hub } = setup(t);
  activityTables(db);
  const at = new Date(Date.now() - 60_000).toISOString();
  for (const id of ['s1', 's2', 's3']) {
    db.prepare('INSERT INTO agent_profile_sessions (sessionId, profileId, profileName, revision, how, projectId, startedAt) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, 'a', 'A', 1, 'started', 'shop', at);
    db.prepare("INSERT INTO activity_actions (fileId, sessionId, callId, at, tool, target, gist, state) VALUES (1, ?, ?, ?, 'Bash', '', 'npm run seed', 'ok')").run(id, id, at);
  }
  const [learning] = await askFacts('get-agent-learnings', 'a');
  assert.deepEqual(await askFacts('propose-agent-note', 'a', learning), { ok: true });
  assert.equal(hub.memories.list('a')[0].state, 'proposed');
  assert.deepEqual(told.changed, ['a']);
});
