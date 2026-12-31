// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a complete export of an agent writes, and the only things it takes out (src/main/agents/agent-package-whole.ts,
// agent-package-mask.ts), made by the app's own wiring on the real stores.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { setup, seasoned, TOKEN } = require('./helpers/agent-package-world');

const { maskSecretsOnly } = require(paths.file('src/main/agents/agent-package-mask.ts'));
const { buildWholePackage } = require(paths.file('src/main/agents/agent-package-whole.ts'));

async function exported(t, change = () => {}) {
  const world = setup(t);
  const agent = seasoned(world);
  change(world, agent);
  const preview = await world.ask('preview-agent-export', agent.id, 'all');
  const text = (name) => preview.files.find((file) => file.path === name)?.text;
  return { world, agent, preview, text, json: (name) => JSON.parse(text(name)) };
}

test('a complete export has every file of the agent', async (t) => {
  const { preview, text } = await exported(t);
  assert.deepEqual(
    preview.files.map((file) => file.path),
    [
      'agent.json',
      'INSTRUCTIONS.md',
      'history.json',
      'skills/audit/SKILL.md',
      'skills/audit/run.sh',
      'skills/audit/sheets/notes.txt',
      'skills/double-check/SKILL.md',
      'skills/double-check/LICENSE.txt',
      'skills/double-check/references/list.md',
      'skills/double-check/scripts/check.sh',
      'skills/tally/SKILL.md',
      'waiting-skills.json',
      'memory.json',
      'memory.md',
      'NOTICE.txt',
    ],
  );
  assert.match(text('NOTICE.txt'), /MIT License/);
  assert.equal(text('INSTRUCTIONS.md'), 'Read the numbers twice.\n');
});

test('agent.json has every field that says who the agent is, its actions with their keys and the state of its skills', async (t) => {
  const { agent, json } = await exported(t);
  const manifest = json('agent.json');
  assert.equal(manifest.format, 'axiboard-agent');
  assert.equal(manifest.version, 2);
  for (const key of ['name', 'role', 'cli', 'model', 'effort', 'icon', 'color', 'permissions', 'toolGroups', 'callable', 'proposes', 'status', 'approved', 'catalogId', 'firstUsedAt', 'createdAt', 'revision']) assert.deepEqual(manifest[key], agent[key], key);
  assert.equal(manifest.catalogId, 'financial-analyst');
  assert.ok(manifest.firstUsedAt);
  assert.deepEqual(manifest.actions, [
    { name: 'Close', prompt: 'Close the month.', opens: 'session', shortcut: 'Ctrl+Alt+KeyK' },
    { name: 'Sum', prompt: 'Sum it up.', opens: 'ask', shortcut: '' },
  ]);
  assert.deepEqual(
    manifest.skills.map(({ name, on, approved, used, lastUsedAt }) => [name, on, approved, used, lastUsedAt]),
    [
      ['audit', true, true, 3, '2026-02-03T04:05:06.000Z'],
      ['double-check', true, true, 0, null],
      ['forecast', false, false, 0, null],
      ['tally', false, true, 0, null],
    ],
  );
  assert.equal(manifest.skills.find((skill) => skill.name === 'audit').source, 'the finance team');
});

test('every version of the instructions and every change of a skill that waits are written', async (t) => {
  const { json } = await exported(t);
  const history = json('history.json');
  assert.deepEqual(
    history.map(({ revision }) => revision),
    [2, 1],
  );
  assert.equal(history[0].instructions, 'Read the numbers twice.');
  const waiting = json('waiting-skills.json');
  assert.deepEqual(
    waiting.map(({ name, body, quote }) => [name, body, quote]),
    [
      ['audit', 'Read them twice.', 'twice'],
      ['forecast', 'Guess well.', undefined],
    ],
  );
  assert.equal(waiting[0].sourceSessionId, undefined);
});

test('every memory is written with its state and its place, and can be read as a page', async (t) => {
  const { world, json, text } = await exported(t);
  const memory = json('memory.json');
  const of = (words) => memory.find((entry) => entry.text.startsWith(words));
  assert.equal(memory.length, 6);
  assert.deepEqual([of('Round').state, of('Round').pinned, of('Round').project, of('Round').evidence], ['active', true, null, ['src/report.js']]);
  assert.deepEqual(of('The books close on Friday').project, { name: 'Fernwood Shop', repositories: [world.project, world.attached].sort((a, b) => of('The books').project.repositories.indexOf(a) - of('The books').project.repositories.indexOf(b)) });
  assert.equal(of('Lanterns').repository, world.attached);
  assert.deepEqual([of('The ledger').stale, of('The ledger').staleReason, of('The ledger').ignored], [true, 'file not found: ledger.csv', ['file:ledger.csv']]);
  assert.equal(of('The books close on Monday').replaces, of('The books close on Friday').number);
  assert.equal(of('The books close on Monday').state, 'proposed');
  assert.equal(of('The key is').by, 'session');
  const page = text('memory.md');
  for (const heading of ['## Everywhere', '## Project Fernwood Shop', `## Repository ${world.attached}`]) assert.ok(page.includes(heading), heading);
  assert.match(page, /ledger\.csv \(out of date\)/);
  assert.match(page, /close on Monday \(waits for a yes\)/);
});

test('only secrets and Axiboard tokens are taken out, and that is counted by file', async (t) => {
  const secret = (world, { id }) => world.agents.update(id, { instructions: `Use ${TOKEN} and axb_abcdefgh1234.` });
  const { preview, text } = await exported(t, secret);
  const all = preview.files.map((file) => file.text).join('');
  assert.ok(!all.includes(TOKEN));
  assert.match(text('skills/audit/sheets/notes.txt'), /jo@example\.org/);
  assert.ok(!all.includes('axb_abcdefgh1234'));
  assert.deepEqual([...new Set(preview.removed.map(({ file }) => file))].sort(), ['INSTRUCTIONS.md', 'history.json', 'skills/audit/run.sh']);
  const kept = maskSecretsOnly(`axb_abcdefgh1234 ${TOKEN} jo@example.org /home/jo/x box.tail1234.ts.net`);
  assert.equal(kept.text.includes('jo@example.org /home/jo/x box.tail1234.ts.net'), true);
  assert.ok(!kept.text.includes('axb_abcdefgh1234') && !kept.text.includes(TOKEN));
  assert.deepEqual(kept.removed, [
    { what: 'secret or private key', count: 1 },
    { what: 'Axiboard token', count: 1 },
  ]);
});

test('a text of the catalog leaves as the app ships it; one that somebody changed is masked in a copy to share', async (t) => {
  const { world, agent, preview, text } = await exported(t);
  const at = 'skills/double-check/references/list.md';
  const shipped = world.agents.catalog.fileText('double-check', 'references/list.md');
  assert.notEqual(maskSecretsOnly(shipped).text, shipped, 'it has words that look like a secret');
  assert.equal(text(at), shipped);
  assert.ok(!preview.removed.some(({ file }) => file === at));
  const copy = await world.ask('preview-agent-export', agent.id, false);
  assert.equal(copy.files.find((file) => file.path === at).text, shipped);

  const { skillBook } = world.agents.knowledge;
  const { id, name, description, body } = skillBook.named(agent.id, 'double-check');
  skillBook.remove(id);
  skillBook.install(agent.id, { name, description, body, files: [{ path: 'references/list.md', text: `${shipped}Mine.\n` }] }, 'me');
  const changed = await world.ask('preview-agent-export', agent.id, false);
  assert.ok(changed.removed.some(({ file }) => file === at));
  const whole = await world.ask('preview-agent-export', agent.id, 'all');
  assert.equal(whole.files.find((file) => file.path === at).text, `${shipped}Mine.\n`, 'nothing in it is a secret by its shape');
});

test('what a complete export does not take is told', async (t) => {
  const { preview } = await exported(t);
  assert.match(preview.leftOut.join(' '), /account and login/);
  assert.match(preview.leftOut.join(' '), /sessions, scheduled tasks and trials/);
});

test('it is saved as it was shown, the files of a skill in their folders', async (t) => {
  const { world, agent, preview } = await exported(t);
  const saved = await world.ask('save-agent-export', agent.id, 'all', preview.hash);
  for (const file of preview.files) assert.equal(fs.readFileSync(path.join(saved.folder, file.path), 'utf8'), file.text, file.path);
  assert.match((await world.ask('save-agent-export', agent.id, true, preview.hash)).error, /changed since this preview/);
});

test('an agent with no memory, waiting skill or notice has no file for them, and a gone project is said so', () => {
  const profile = { name: 'Bare', role: '', model: '', instructions: '', catalogId: null };
  const input = { profile, actions: [], skills: [], memory: [], revisions: [], notice: '', shipped: new Set(), projectOf: () => null, ignoredOf: () => [] };
  assert.deepEqual(
    buildWholePackage(input).files.map((file) => file.path),
    ['agent.json', 'INSTRUCTIONS.md', 'history.json'],
  );
  const entry = { id: 'm1', text: 'Old', kind: 'fact', state: 'active', stale: false, projectId: 'gone', repository: null, evidence: [], replaces: null };
  const files = buildWholePackage({ ...input, memory: [entry] }).files;
  assert.match(files.find((file) => file.path === 'memory.md').text, /## Project that is gone/);
  assert.deepEqual(JSON.parse(files.find((file) => file.path === 'memory.json').text)[0].project, { name: '', repositories: [] });
});

test('a project that is gone since, and a skill that waits with files of its own, are written too', async (t) => {
  const projects = [{ id: 'p1', name: 'Fernwood Shop' }];
  const world = setup(t, { projects });
  const agent = seasoned(world);
  world.agents.knowledge.skillBook.importOne(agent.id, { name: 'pack', description: 'Packs', body: 'Pack.', files: [{ path: 'list.md', text: TOKEN }] }, 'a folder');
  projects.length = 0;
  const { files } = await world.ask('preview-agent-export', agent.id, 'all');
  const json = (name) => JSON.parse(files.find((file) => file.path === name).text);
  const pack = json('waiting-skills.json').find((skill) => skill.name === 'pack');
  assert.equal(pack.files[0].path, 'list.md');
  assert.ok(!pack.files[0].text.includes(TOKEN));
  assert.deepEqual(json('memory.json').find((entry) => entry.text.endsWith('on Friday')).project, { name: '', repositories: [] });
});
