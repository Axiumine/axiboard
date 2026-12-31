// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What must be the same on both computers after a complete export and its import, and what would be easy to lose on the
// way: a long memory, a script that names its secrets, the repository of a project, where the texts come from.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { brought, exported, remote, setup } = require('./helpers/agent-package-world');

const SCRIPT = 'const token = process.env.API_TOKEN;\r\nconst password = readPassword();\r\nlog({ apiKey: keyOf(config) });\r\n';

/** The complete copy of an agent, saved in a folder. */
async function saved(world, id, scope = 'all') {
  const { hash } = await world.ask('preview-agent-export', id, scope);
  return (await world.ask('save-agent-export', id, scope, hash)).folder;
}

test('an agent that remembers a lot comes back with all of it', async (t) => {
  const { from, agent, folder } = await exported(t, (world) => {
    const { id } = world.agents.adopt('financial-analyst');
    for (let at = 0; at < 260; at += 1) world.agents.knowledge.memories.add(id, { text: `${at} ${'word '.repeat(90)}`.trim() });
  });
  assert.ok(fs.statSync(path.join(folder, 'memory.md')).size > 110_000);
  const { id, knowledge } = await brought(t, folder);
  const texts = (memories, of) =>
    memories
      .list(of)
      .map((entry) => entry.text)
      .sort();
  const masked = (text) => (text.startsWith('The key is') ? 'The key is ***' : text);
  assert.deepEqual(texts(knowledge.memories, id), texts(from.agents.knowledge.memories, agent.id).map(masked).sort());
});

test('a script that reads its secrets from the environment comes back to the letter, approved', async (t) => {
  const from = setup(t);
  const { id } = from.agents.create({ name: 'Runner', role: 'Runs', instructions: 'Run it.' });
  from.agents.knowledge.skillBook.install(id, { name: 'run', description: 'Runs', body: 'Set `token = readToken()` first.', files: [{ path: 'run.js', text: SCRIPT }] }, 'me');
  const { knowledge, id: back, preview } = await brought(t, await saved(from, id));
  const [skill] = knowledge.skillBook.written(back);
  assert.deepEqual([skill.body, skill.files], ['Set `token = readToken()` first.', [{ path: 'run.js', text: SCRIPT }]]);
  assert.deepEqual(preview.notes, []);
});

test('the instructions of an agent of the catalog are not masked, also when this app has others', async (t) => {
  const from = setup(t);
  const { id } = from.agents.adopt('economist');
  // As an earlier version of the app shipped them.
  const old = 'Never write password: hunter2 in a file.';
  from.database.prepare('UPDATE agent_profiles SET instructions = ? WHERE id = ?').run(old, id);
  from.database.prepare('UPDATE agent_profile_revisions SET instructions = ? WHERE profileId = ?').run(old, id);
  const { to, id: back } = await brought(t, await saved(from, id));
  assert.equal(to.agents.store.get(back).instructions, old);
  from.agents.update(id, { instructions: `${old} My password: swordfish` });
  const { to: other, id: changed } = await brought(t, await saved(from, id));
  assert.ok(!other.agents.store.get(changed).instructions.includes('swordfish'));
});

test('the memories of a project that is not here wait under its repository, and are used when it comes', async (t) => {
  const url = 'https://example.com/fernwood/shop.git';
  const { folder } = await exported(t, (from) => remote(from.attached, url));
  const { to, id, knowledge, preview } = await brought(t, folder, { projects: [{ id: 'p9', name: 'Tidewater API' }] });
  const friday = () => knowledge.memories.list(id).find((entry) => entry.text.endsWith('on Friday'));
  // The first folder of the project has no repository: its path says nothing here.
  assert.equal(friday().repository, 'example.com/fernwood/shop');
  assert.ok(preview.notes.some((note) => note.endsWith('They are kept, and used once their repository is here or you give them a place.')));
  const used = () => knowledge.memory(id, 'p9').some(({ text }) => text.endsWith('on Friday'));
  assert.equal(used(), false);
  remote(to.attached, url);
  assert.equal(used(), true);
});

test('the notice of the texts goes with a copy, with an import and with the export of either', async (t) => {
  const world = setup(t);
  const { id } = world.agents.adopt('economist');
  world.agents.update(id, { instructions: 'Changed since.' });
  const copy = world.agents.duplicate(id);
  const own = world.agents.duplicate(world.agents.adopt('debugger').id);
  for (const scope of [false, 'all']) {
    const folder = await saved(world, copy.id, scope);
    assert.match(fs.readFileSync(path.join(folder, 'NOTICE.txt'), 'utf8'), /MIT License/);
    const { to, id: made } = await brought(t, folder, { asItWas: false });
    assert.equal(to.agents.store.get(made).catalogId, null, 'it is no agent of the catalog');
    assert.ok(fs.existsSync(path.join(await saved(to, made, scope), 'NOTICE.txt')));
    assert.ok(!fs.existsSync(path.join(await saved(world, own.id, scope), 'NOTICE.txt')));
  }
});

test('one that is here already from the same agent of the catalog is told', async (t) => {
  const { folder } = await exported(t);
  const { to, id, preview } = await brought(t, folder, { prepare: (world) => world.agents.adopt('financial-analyst') });
  assert.ok(preview.notes.includes('Financial Analyst is here already, made of the same agent of the catalog: you will have both.'));
  assert.equal(to.agents.adopt('financial-analyst').id, id, 'the one that has worked is the one the catalog leads to');
});
