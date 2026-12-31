// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A complete export brought to another computer: as it was on the user's word, else waiting for a yes, with the places
// and the shortcuts that computer has (agent-package-back.ts, -service.ts), on the real stores.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { brought, exported, remote, setup, temp } = require('./helpers/agent-package-world');

const { placeOf } = require(paths.file('src/main/agents/agent-package-back.ts'));

const memoriesBy = (knowledge, id) => Object.fromEntries(knowledge.memories.list(id).map((entry) => [entry.text.split(' is ')[0], entry]));

test('as it was, the agent comes back approved, used, with its settings and no looser permission', async (t) => {
  const { from, agent, folder } = await exported(t);
  const { to, preview, id } = await brought(t, folder);
  assert.equal(preview.isWhole, true);
  const made = to.agents.store.get(id);
  for (const key of ['name', 'role', 'instructions', 'revision', 'model', 'effort', 'icon', 'color', 'toolGroups', 'callable', 'proposes', 'status', 'catalogId', 'firstUsedAt', 'createdAt']) assert.deepEqual(made[key], agent[key], key);
  assert.deepEqual([made.approved, made.origin, made.permissions], [true, 'import', { permissionMode: 'plan' }]);
  assert.ok(preview.notes.some((note) => note.includes('looser') && note.includes('dangerouslySkipPermissions')));
  assert.deepEqual(to.agents.store.revisions(id), from.agents.store.revisions(agent.id));
});

test('as it was, the actions keep their keys and the skills their state, files and change that waits', async (t) => {
  const { from, agent, folder } = await exported(t);
  const { id, knowledge, preview } = await brought(t, folder);
  assert.deepEqual(
    knowledge.actions.list(id).map(({ name, shortcut }) => [name, shortcut]),
    [
      ['Close', 'Ctrl+Alt+KeyK'],
      ['Sum', ''],
    ],
  );
  const state = (skill) => [skill.name, skill.on, skill.approvedHash !== '', skill.used, skill.lastUsedAt, skill.files.map((file) => file.path), skill.proposal?.body ?? null];
  assert.deepEqual(knowledge.skillBook.list(id).map(state), from.agents.knowledge.skillBook.list(agent.id).map(state));
  const audit = knowledge.skillBook.named(id, 'audit');
  assert.equal(audit.source, 'the finance team');
  assert.match(knowledge.skillBook.fileText(audit.id, 'sheets/notes.txt'), /jo@example\.org/);
  // Its words look like a secret, but the catalog of this computer has the same.
  const shipped = knowledge.skillBook.named(id, 'double-check');
  assert.equal(knowledge.skillBook.fileText(shipped.id, 'references/list.md'), from.agents.catalog.fileText('double-check', 'references/list.md'));
  assert.ok(!preview.notes.some((note) => note.includes('double-check')));
});

test('as it was, every memory is back in the state it had, with what waits to change it', async (t) => {
  const { folder } = await exported(t);
  const { id, knowledge } = await brought(t, folder);
  const got = memoriesBy(knowledge, id);
  const friday = knowledge.memories.list(id).find((entry) => entry.text.endsWith('on Friday'));
  const monday = knowledge.memories.list(id).find((entry) => entry.text.endsWith('on Monday'));
  assert.deepEqual([friday.state, friday.projectId], ['active', 'p1']);
  assert.deepEqual([monday.state, monday.replaces, monday.by], ['proposed', friday.id, 'session']);
  assert.deepEqual([got['Round to thousands'].pinned, got['Round to thousands'].evidence], [true, ['src/report.js']]);
  assert.deepEqual([got['The ledger'].stale, got['The ledger'].staleReason], [true, 'file not found: ledger.csv']);
  assert.deepEqual(knowledge.memories.ignoredOf(got['The ledger'].id), ['file:ledger.csv']);
});

test('without "as it was" everything waits for a yes, with no limit of twenty memories', async (t) => {
  const { folder } = await exported(t, (from) => {
    const { id } = from.agents.adopt('financial-analyst');
    for (let at = 0; at < 25; at += 1) from.agents.knowledge.memories.add(id, { text: `Box ${at}` });
  });
  const { to, id, knowledge, preview } = await brought(t, folder, { asItWas: false });
  const made = to.agents.store.get(id);
  assert.deepEqual([made.approved, made.catalogId, made.firstUsedAt], [false, null, null]);
  // What it may not do holds from the start: the preview said so.
  assert.deepEqual([made.permissions, made.toolGroups, made.callable, made.proposes], [{ permissionMode: 'plan' }, ['read', 'plan'], false, false]);
  assert.deepEqual(
    knowledge.skillBook.list(id).map((skill) => [skill.on, skill.approvedHash]),
    knowledge.skillBook.list(id).map(() => [false, '']),
  );
  const memories = knowledge.memories.list(id);
  assert.ok(memories.every((entry) => entry.state === 'proposed'));
  assert.ok(memories.length > 20);
  assert.ok(!memories.some((entry) => entry.text.includes('ledger') || entry.text.endsWith('Monday')), 'what was out of date or waited to change another is not asked');
  assert.ok(
    memories.some((entry) => entry.text.startsWith('The key is')),
    'what was new and waited still waits',
  );
  assert.ok(preview.notes.includes('Only an agent brought back as it was takes these: memories out of date, or that wait to change another: 2; changes of skills that wait: 1.'));
});

test('a project of a memory is found by its name, whatever its case', async (t) => {
  const { folder } = await exported(t);
  const { id, knowledge, preview } = await brought(t, folder, { projects: [{ id: 'other', name: 'fernwood shop' }] });
  const friday = knowledge.memories.list(id).find((entry) => entry.text.endsWith('on Friday'));
  assert.equal(friday.projectId, 'other');
  assert.ok(!preview.notes.some((note) => note.includes('Fernwood Shop')));
});

test('else it is found by a repository it has, and the entry of a repository follows it too', async (t) => {
  const url = 'https://example.com/fernwood/shop.git';
  const { folder } = await exported(t, (from) => remote(from.attached, url));
  const { id, knowledge } = await brought(t, folder, { projects: [{ id: 'p9', name: 'Tidewater API' }], prepare: (to) => remote(to.attached, url) });
  const list = knowledge.memories.list(id);
  assert.equal(list.find((entry) => entry.text.endsWith('on Friday')).projectId, 'p9');
});

test('a project that is not here is told, and its memories are kept under its repository', async (t) => {
  const { from, folder } = await exported(t);
  const { id, knowledge, preview } = await brought(t, folder, { projects: [{ id: 'p9', name: 'Tidewater API' }] });
  const friday = knowledge.memories.list(id).find((entry) => entry.text.endsWith('on Friday'));
  assert.equal(friday.projectId, null);
  assert.ok([from.project, from.attached].includes(friday.repository));
  assert.ok(preview.notes.some((note) => note.startsWith('Memories of a project or a repository that is not here:') && note.includes('Fernwood Shop')));
});

test('keys that are taken here are told, and the action comes without them', async (t) => {
  const { folder } = await exported(t);
  const prepare = (to) => {
    const other = to.agents.create({ name: 'Other' });
    to.agents.knowledge.actions.save(other.id, { name: 'Mine', prompt: 'p', shortcut: 'Ctrl+Alt+KeyK' });
  };
  const { id, knowledge, preview } = await brought(t, folder, { prepare });
  assert.ok(preview.notes.includes('Actions whose shortcut is taken here, and come without it: Close.'));
  assert.deepEqual(
    knowledge.actions.list(id).map((action) => action.shortcut),
    ['', ''],
  );
});

test('instructions edited in the folder become one more version', async (t) => {
  const { folder } = await exported(t);
  fs.writeFileSync(path.join(folder, 'INSTRUCTIONS.md'), 'Read them three times.\n');
  const { to, id } = await brought(t, folder);
  assert.deepEqual(
    to.agents.store
      .revisions(id)
      .map(({ revision, instructions, by }) => [revision, instructions, by])
      .slice(0, 1),
    [[3, 'Read them three times.', 'import']],
  );
});

test('an agent of a catalog this app does not have comes back as one of the user', async (t) => {
  const { folder } = await exported(t);
  const file = path.join(folder, 'agent.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), catalogId: 'astronomer', status: 'archived' }));
  const { to, id } = await brought(t, folder);
  assert.deepEqual([to.agents.store.get(id).catalogId, to.agents.store.get(id).status], [null, 'archived']);
});

test('brought twice, the second is another agent with the same name and the keys stay with the first', async (t) => {
  const { folder } = await exported(t);
  const { to, id } = await brought(t, folder);
  const again = await to.ask('pick-agent-import', 'folder');
  const second = (await to.ask('import-agent', again.token, true)).id;
  const [a, b] = [id, second].map((one) => to.agents.store.get(one));
  assert.equal(a.name, b.name);
  assert.notEqual(a.slug, b.slug);
  assert.deepEqual(
    to.agents.knowledge.actions.list(second).map((action) => action.shortcut),
    ['', ''],
  );
});

test('a folder that is not a complete export cannot come back as it was, and stays to be imported', async (t) => {
  const to = setup(t);
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'agent.json'), JSON.stringify({ format: 'axiboard-agent', version: 1, name: 'Old' }));
  fs.writeFileSync(path.join(dir, 'memory.md'), '# Memory\n\n- [lesson] Small steps\n');
  to.chosen = dir;
  const preview = await to.ask('pick-agent-import', 'folder');
  assert.equal(preview.isWhole, false);
  assert.match((await to.ask('import-agent', preview.token, true)).error, /does not have all of the agent/);
  const { id } = await to.ask('import-agent', preview.token);
  assert.equal(to.agents.store.get(id).approved, false);
  assert.deepEqual(
    to.agents.knowledge.memories.list(id).map(({ text, state }) => [text, state]),
    [['Small steps', 'proposed']],
  );
});

test('an import that fails leaves nothing of the agent behind, as it was or not', async (t) => {
  const { folder } = await exported(t);
  for (const [asItWas, method] of [
    [true, 'bringBack'],
    [false, 'offer'],
  ]) {
    const to = setup(t);
    to.chosen = folder;
    const preview = await to.ask('pick-agent-import', 'folder');
    const { memories, actions } = to.agents.knowledge;
    t.mock.method(memories, method, () => {
      throw new Error('disk full');
    });
    assert.equal((await to.ask('import-agent', preview.token, asItWas)).error, 'disk full');
    assert.deepEqual(to.agents.store.list(), []);
    assert.deepEqual(actions.list(null), []);
    for (const table of ['agent_profile_skills', 'agent_profile_revisions']) assert.equal(to.database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
  }
});

test('a folder with no history, a skill never approved and a change of an entry that is missing', async (t) => {
  const to = setup(t);
  const dir = temp(t);
  fs.mkdirSync(path.join(dir, 'skills', 'draft'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'draft', 'SKILL.md'), '---\nname: draft\ndescription: Drafts\n---\n\nDraft it.\n');
  fs.writeFileSync(path.join(dir, 'agent.json'), JSON.stringify({ format: 'axiboard-agent', version: 2, name: 'Scribe', skills: [{ name: 'draft', approved: false, on: true }] }));
  fs.writeFileSync(path.join(dir, 'memory.json'), JSON.stringify([{ number: 2, text: 'Instead of nothing', state: 'proposed', replaces: 9 }]));
  to.chosen = dir;
  const preview = await to.ask('pick-agent-import', 'folder');
  const { id } = await to.ask('import-agent', preview.token, true);
  const [skill] = to.agents.knowledge.skillBook.list(id);
  assert.deepEqual([skill.on, skill.approvedHash, skill.proposal.body], [false, '', 'Draft it.']);
  assert.deepEqual(to.agents.knowledge.memories.list(id), []);
  assert.deepEqual(
    to.agents.store.revisions(id).map(({ revision, by }) => [revision, by]),
    [[1, 'import']],
  );
});

test('a place that has no name or repository here is kept under what is known of it', () => {
  const places = { projects: [], repositories: [] };
  const at = (project, repository = null) => placeOf({ project, repository }, places);
  assert.deepEqual(at({ name: 'Tidewater API', repositories: [] }), { projectId: null, repository: 'Tidewater API', isHere: false });
  assert.equal(at({ name: '', repositories: [] }).repository, 'a project that is gone');
  assert.equal(at(null).isHere, true);
  assert.equal(at(null, 'example.com/x').isHere, false);
});
