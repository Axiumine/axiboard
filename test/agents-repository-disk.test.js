// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a write takes away from the team folder of a repository (src/main/agents/repository/disk.ts), on a real disk: only
// what was shown, before anything is written, and all of it is put back when a part fails.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { TOKEN } = require('./helpers/agent-package-world');
const { TEAM, at, computer, files, itemOf, previewed, pulled, put, reviewer, states, taken, text, written } = require('./helpers/repository-agents-world');

const SHIP = `${TEAM}/agents/reviewer/skills/ship`;
const WORDS = { name: 'ship', description: 'Ships', body: 'Ship it.' };

/** An agent whose skill has those files, written in the repository. */
async function sharing(t, texts) {
  const world = computer(t);
  const { id } = reviewer(world);
  const { skillBook } = world.agents.knowledge;
  const has = (next) => skillBook.restore(id, { ...WORDS, files: Object.entries(next).map(([file, said]) => ({ path: file, text: said })) }, 'me');
  has(texts);
  await written(world, 'agent', id);
  return { world, id, has, drop: () => skillBook.remove(skillBook.named(id, 'ship').id) };
}

const all = (world) => files(world).map((file) => [file, text(world, file)]);
const inShip = (world) => files(world).flatMap((file) => (file.startsWith('agents/reviewer/skills/ship/') ? [file.slice('agents/reviewer/skills/ship/'.length)] : []));

test('a SKILL.md in a folder of a skill goes alone, and what is beside it stays', async (t) => {
  const { world, id, has } = await sharing(t, { 'docs/SKILL.md': 'a\n', 'docs/keep.md': 'b\n' });
  has({ 'docs/keep.md': 'b\n' });
  const { preview } = await written(world, 'agent', id);
  assert.deepEqual([preview.files, preview.removed], [[], [`${SHIP}/docs/SKILL.md`]]);
  assert.deepEqual(inShip(world), ['docs/keep.md', 'SKILL.md']);
  assert.deepEqual(await states(world), { reviewer: 'same' });
});

test('a file that only changes the case of its name is still there, with its new name', async (t) => {
  const { world, id, has } = await sharing(t, { 'readme.md': 'Read.\n', 'docs/a.md': 'a\n' });
  has({ 'README.md': 'Read.\n', 'docs/a.md': 'a\n' });
  const { preview } = await written(world, 'agent', id);
  assert.deepEqual([preview.files.map((file) => file.path), preview.removed], [[`${SHIP}/README.md`], [`${SHIP}/readme.md`]]);
  assert.deepEqual(fs.readdirSync(at(world, 'agents/reviewer/skills/ship')).toSorted(), ['README.md', 'SKILL.md', 'docs']);
  assert.equal(text(world, 'agents/reviewer/skills/ship/README.md'), 'Read.\n');
  assert.deepEqual(await states(world), { reviewer: 'same' });
});

test('a file can become a folder, and one that is a folder for a file says what is in the way', async (t) => {
  const { world, id, has } = await sharing(t, { run: 'a\n' });
  has({ 'run/go.sh': 'b\n' });
  await written(world, 'agent', id);
  assert.deepEqual([inShip(world), await states(world)], [['run/go.sh', 'SKILL.md'], { reviewer: 'same' }]);
  const before = all(world);
  has({ run: 'a\n' });
  assert.match((await previewed(world, 'agent', id)).error, /ship\/run is not a file, or is a link: nothing was written/);
  assert.deepEqual(all(world), before);
});

test('the folder of a skill that goes is taken away whole, with its empty folders and what a file manager left', async (t) => {
  const { world, id, drop } = await sharing(t, { 'run/go.sh': 'a\n' });
  fs.mkdirSync(at(world, 'agents/reviewer/skills/ship/empty/inside'), { recursive: true });
  put(world, 'agents/reviewer/skills/ship/run/.DS_Store', 'x');
  put(world, 'agents/reviewer/skills/ship/.env', 'by hand');
  drop();
  const { preview } = await written(world, 'agent', id);
  assert.deepEqual(preview.removed.toSorted(), [`${SHIP}/.env`, `${SHIP}/SKILL.md`, `${SHIP}/run/go.sh`]);
  assert.equal(fs.existsSync(at(world, 'agents/reviewer/skills/ship')), false);
});

test('a file that comes while the folder is taken away stops the write, and all is as it was', async (t) => {
  const { world, id, drop } = await sharing(t, { 'run/go.sh': 'a\n' });
  put(world, 'agents/reviewer/skills/ship/run/.DS_Store', 'x');
  fs.chmodSync(at(world, 'agents/reviewer/skills/ship/run/go.sh'), 0o700);
  world.agents.update(id, { instructions: 'Read it twice.' });
  drop();
  const { token } = await previewed(world, 'agent', id);
  const before = all(world);
  const { unlinkSync } = fs;
  const mocked = t.mock.method(fs, 'unlinkSync', (file) => {
    unlinkSync(file);
    if (String(file).endsWith('go.sh')) put(world, 'agents/reviewer/skills/ship/work.md', 'just saved');
  });
  const { error } = await world.ask('write-repository-files', token);
  mocked.mock.restore();
  assert.equal(error, `${SHIP}/work.md came after this was shown: nothing was written. Look at it again.`);
  assert.equal(text(world, 'agents/reviewer/skills/ship/work.md'), 'just saved');
  fs.rmSync(at(world, 'agents/reviewer/skills/ship/work.md'));
  assert.deepEqual(all(world), before);
  assert.equal(fs.statSync(at(world, 'agents/reviewer/skills/ship/run/go.sh')).mode & 0o100, 0o100);
  assert.deepEqual(await states(world), { reviewer: 'changedHere' });
});

test('a folder that the system does not let go puts everything back', async (t) => {
  const { world, id, drop } = await sharing(t, { 'run/go.sh': 'a\n' });
  world.agents.update(id, { instructions: 'Read it twice.' });
  drop();
  const { token } = await previewed(world, 'agent', id);
  const before = all(world);
  const { rmdirSync } = fs;
  const mocked = t.mock.method(fs, 'rmdirSync', (dir) => {
    if (path.basename(dir) === 'ship') throw new Error('EBUSY: resource busy or locked');
    rmdirSync(dir);
  });
  assert.match((await world.ask('write-repository-files', token)).error, /EBUSY/);
  mocked.mock.restore();
  assert.deepEqual(all(world), before);
  assert.deepEqual(await states(world), { reviewer: 'changedHere' });
});

test('a file that goes and that changed after it was shown stops the write, a text or not', async (t) => {
  for (const [file, more] of [
    ['run/go.sh', 'work done since\n'],
    ['logo.png', 'c\0d'],
  ]) {
    const { world, id, drop } = await sharing(t, { 'run/go.sh': 'a\n' });
    put(world, 'agents/reviewer/skills/ship/logo.png', 'a\0b');
    put(world, 'agents/reviewer/skills/ship/run/go.sh', 'changed in the repository\n');
    drop();
    const { token, removed } = await previewed(world, 'agent', id);
    assert.ok(removed.includes(`${SHIP}/${file}`));
    put(world, `agents/reviewer/skills/ship/${file}`, more);
    assert.match((await world.ask('write-repository-files', token)).error, /changed here or in the repository since this was shown/);
    assert.equal(text(world, `agents/reviewer/skills/ship/${file}`), more);
  }
});

test('a file that is no text and has the name of one that is written is told before it is written over', async (t) => {
  const { world, id, has } = await sharing(t, {});
  put(world, 'agents/reviewer/skills/ship/logo.txt', 'a\0b');
  has({ 'logo.txt': 'A logo.\n' });
  const { preview } = await written(world, 'agent', id);
  assert.deepEqual(preview.notes, [`These files are in the folder and are no text that can be shown. They are written over: ${SHIP}/logo.txt.`]);
  assert.equal(text(world, 'agents/reviewer/skills/ship/logo.txt'), 'A logo.\n');
});

test('a skill whose name cannot be a folder on every computer stops the write', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world);
  for (const name of ['aux', 'con', 'com1']) {
    const { id: skill } = world.agents.knowledge.skillBook.save(id, { ...WORDS, name });
    assert.equal((await previewed(world, 'agent', id)).error, `${name}, a skill of Reviewer, cannot be the name of a folder on every computer. Give it another name.`);
    world.agents.knowledge.skillBook.remove(skill);
  }
  assert.ok((await previewed(world, 'agent', id)).token);
});

test('a secret in the effort, which OpenCode takes as a text, stops the write', async (t) => {
  const world = computer(t);
  const { id } = world.agents.create({ name: 'Reader', instructions: 'Read.', cli: 'opencode', effort: TOKEN });
  assert.equal(world.agents.store.get(id).effort, TOKEN);
  const { token, stops } = await previewed(world, 'agent', id);
  assert.deepEqual([token, stops], [null, [{ file: `${TEAM}/agents/reader/agent.json`, what: 'secret or private key', count: 1 }]]);
});

test('an approved agent with permissions of its own waits for a new yes when its file changes its CLI', async (t) => {
  const from = computer(t);
  const { id: mine } = from.agents.create({ name: 'Reader', instructions: 'Read.', cli: 'claude' });
  await written(from, 'agent', mine);
  for (const [permissions, approved] of [
    [{ permissionMode: 'plan' }, false],
    [{}, true],
  ]) {
    const to = computer(t);
    pulled(from, to);
    const { id } = await taken(to, 'agent', 'reader');
    to.agents.approve(id);
    to.agents.update(id, { permissions });
    put(to, 'agents/reader/agent.json', { ...JSON.parse(text(to, 'agents/reader/agent.json')), cli: 'codex' });
    const { look } = await taken(to, 'agent', 'reader');
    assert.equal(
      look.items[0].notes.some((note) => note.startsWith('Its CLI changes, and the permissions you gave it')),
      !approved,
    );
    const { cli, approved: isApproved, permissions: kept } = to.agents.store.get(id);
    assert.deepEqual([cli, isApproved, kept], ['codex', approved, permissions]);
    assert.equal((await itemOf(to, 'reader')).here.approved, approved);
  }
});
