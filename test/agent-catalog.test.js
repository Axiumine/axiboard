// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalog of ready agents as the app reads it from its files (src/main/agents/catalog.ts): what a list and a page
// get, a build without the folder or with a broken one, and names that are not in the catalog.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { CATALOG } = require('./helpers/agent-profiles-world');

const { AgentCatalog } = require(paths.file('src/main/agents/catalog.ts'));
const { Refusal } = require(paths.file('src/main/session-control-messages.ts'));

const catalog = () => new AgentCatalog(CATALOG);
const idsOf = (rows) => rows.map(({ id }) => id);
const refusedWith = (run, message) => assert.throws(run, (err) => err instanceof Refusal && err.message === message);

/** A copy of the small catalog in a folder of its own, to make a variant of. */
function copied(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-catalog-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(CATALOG, dir, { recursive: true });
  return dir;
}

test('the list has the areas and the agents in the order of the file, without where each one comes from', () => {
  const { areas, agents } = catalog().list();
  assert.deepEqual(
    areas.map(({ id }) => id),
    ['engineering', 'finance'],
  );
  assert.deepEqual(idsOf(agents), ['debugger', 'financial-analyst', 'economist']);
  assert.deepEqual(Object.keys(agents[0]).sort(), ['area', 'color', 'icon', 'id', 'name', 'role', 'skills']);
  assert.equal(catalog().has('economist'), true);
  assert.equal(catalog().has('astrologer'), false);
});

test('a page of an agent has its instructions and its skills, with the files of each by name and size', () => {
  const agent = catalog().agent('debugger');
  assert.equal(agent.instructions, 'You find why something fails.');
  assert.deepEqual(
    agent.skillDetails.map(({ name, description }) => [name, description]),
    [
      ['double-check', 'Use before saying that something is done.'],
      ['plain-words', agent.skillDetails[1].description],
    ],
  );
  const [doubleCheck, plainWords] = agent.skillDetails;
  assert.deepEqual(doubleCheck.files.map(({ path: file }) => file).sort(), ['LICENSE.txt', 'references/list.md', 'scripts/check.sh']);
  for (const file of doubleCheck.files) assert.deepEqual(Object.keys(file).sort(), ['path', 'size']);
  assert.deepEqual(plainWords.files, []);
  assert.equal('words' in doubleCheck, false, 'the texts are asked for apart');
});

test('an agent written for Axiboard has no source and no notice; one from upstream has both, at the commit read', () => {
  const own = catalog().agent('debugger');
  assert.deepEqual([own.source, own.license], ['', 'GPL-3.0-only']);
  const theirs = catalog().agent('economist');
  assert.deepEqual([theirs.source, theirs.license], ['https://example.com/agents/blob/abc123/finance/economist.md', 'MIT']);
  assert.equal(catalog().notice('debugger'), '');
  assert.equal(catalog().notice(null), '');
  assert.match(catalog().notice('astrologer'), /MIT License/, 'one of another version is taken to be of the repository');
  assert.equal(new AgentCatalog(path.join(CATALOG, 'nowhere')).notice('economist'), '');
  assert.match(catalog().notice('economist'), /MIT License/);
});

test('a skill is given with its texts, and a file of it only by a name it has', () => {
  const read = catalog();
  const skill = read.skill('double-check');
  assert.match(skill.words.body, /^# Double check/);
  assert.equal(skill.license, 'MIT');
  assert.match(read.fileText('double-check', 'references/list.md'), /\S/);
  assert.equal(read.skill('double-check'), skill, 'read once');
  for (const file of ['SKILL.md', '../plain-words/SKILL.md', '../../catalog.json', path.join(CATALOG, 'catalog.json'), 'references', '']) refusedWith(() => read.fileText('double-check', file), 'This skill has no such file.');
});

test('the texts of an agent and of skills are given together, and a name that is not here adds none', () => {
  const read = catalog();
  const texts = read.texts('debugger', ['double-check', 'mine']);
  assert.ok(texts.has('You find why something fails.') && texts.has('Use before saying that something is done.') && texts.has(read.fileText('double-check', 'references/list.md')));
  assert.equal(read.texts('mine', []).size, 0);
  assert.equal(read.texts(null, ['mine']).size, 0);
});

test('a name that is not in the catalog is refused, one that tries to leave the folder too', () => {
  for (const name of ['astrologer', '../catalog', '../../agent-catalog/agents/debugger', 'debugger/', '']) {
    assert.throws(() => catalog().agent(name), { message: 'There is no such agent in the catalog.' });
    refusedWith(() => catalog().skill(name), 'There is no such skill in the catalog.');
    refusedWith(() => catalog().fileText(name, 'SKILL.md'), 'There is no such skill in the catalog.');
  }
});

test('a search finds the agents that have every word in their name, role or area, as many as asked', () => {
  const found = (query, most = 20) => idsOf(catalog().search(query, most));
  assert.deepEqual(found('NUMBERS company'), ['financial-analyst']);
  assert.deepEqual(found('finance'), ['financial-analyst', 'economist']);
  assert.deepEqual(found('software engineering'), ['debugger']);
  assert.deepEqual(found('finance', 1), ['financial-analyst']);
  assert.deepEqual(found('numbers markets'), []);
  assert.deepEqual(found('   '), ['debugger', 'financial-analyst', 'economist']);
});

test('an agent of an area that the file does not name is still found by its own words', (t) => {
  const dir = copied(t);
  const file = path.join(dir, 'catalog.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.areas = [];
  fs.writeFileSync(file, JSON.stringify(data));
  assert.deepEqual(idsOf(new AgentCatalog(dir).search('debugger', 5)), ['debugger']);
});

test('a build without the folder has no catalog, and every name is refused', (t) => {
  const none = new AgentCatalog(path.join(copied(t), 'nothing-here'));
  assert.deepEqual(none.list(), { areas: [], agents: [] });
  assert.equal(none.has('debugger'), false);
  assert.deepEqual(none.search('', 20), []);
  assert.equal(none.notice('debugger'), '');
  refusedWith(() => none.agent('debugger'), 'There is no such agent in the catalog.');
});

test('a list that is broken is an error each time, never an empty catalog', (t) => {
  const dir = copied(t);
  fs.writeFileSync(path.join(dir, 'catalog.json'), '{ not json');
  const broken = new AgentCatalog(dir);
  assert.throws(() => broken.list(), SyntaxError);
  assert.throws(() => broken.has('debugger'), SyntaxError);
});

test('a text that is missing fails the agent or the skill that needs it, and the rest of the list stays', (t) => {
  const dir = copied(t);
  fs.rmSync(path.join(dir, 'agents', 'economist.md'));
  fs.rmSync(path.join(dir, 'skills', 'plain-words'), { recursive: true });
  const read = new AgentCatalog(dir);
  assert.equal(read.list().agents.length, 3);
  assert.throws(() => read.agent('economist'), /ENOENT/);
  assert.throws(() => read.agent('debugger'), /ENOENT/);
  assert.equal(read.agent('financial-analyst').name, 'Financial Analyst');
});

test('a hidden file that the computer leaves in a skill’s folder is not a file of the skill', (t) => {
  const dir = copied(t);
  fs.writeFileSync(path.join(dir, 'skills', 'plain-words', '.DS_Store'), 'x');
  fs.mkdirSync(path.join(dir, 'skills', 'plain-words', '.cache'));
  fs.writeFileSync(path.join(dir, 'skills', 'plain-words', '.cache', 'old.md'), 'x');
  assert.deepEqual(new AgentCatalog(dir).skill('plain-words').files, []);
});
