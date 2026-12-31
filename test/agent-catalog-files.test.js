// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalog that comes with the app (templates/agent-catalog): every agent and every skill can be made the user's as
// it is, nothing is missing or left over, and each text says where it is from and under which licence. A text goes in
// only after it was read whole: this finds what a person may miss, and is no substitute for that.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { createAgentWorld } = require('./helpers/agent-tools-rig');

const { AgentCatalog } = require(paths.file('src/main/agents/catalog.ts'));
const { checkFiles, checkSkill } = require(paths.file('src/main/agents/skill-check.ts'));
const { isSkillPath, readSkillFiles } = require(paths.file('src/main/agents/skill-files.ts'));
const { readFrontmatter } = require(paths.file('src/main/claude-local-commands.ts'));
const profile = require(paths.file('shared/src/agent-profile.ts'));
const knowledge = require(paths.file('shared/src/agent-knowledge.ts'));
const licenses = require('../scripts/agent-catalog-licenses');

const FOLDER = path.join(__dirname, '..', 'templates', 'agent-catalog');
const file = JSON.parse(fs.readFileSync(path.join(FOLDER, 'catalog.json'), 'utf8'));
const catalog = new AgentCatalog(FOLDER);

const ID = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
const MOST_SKILLS = 4;
/** Warnings of texts that name the danger to warn of it, or to look for it: read, and right as they are. */
const READ = require('./fixtures/agent-catalog-warnings.json');
/** The mark of each text as it was when a person read it whole. */
const MARKS = require('./fixtures/agent-catalog-read.json');

const read = (...parts) => fs.readFileSync(path.join(FOLDER, ...parts), 'utf8');
const once = (values, what) => assert.deepEqual([...new Set(values)], values, `${what}: one is there twice`);
const under = (folder) => fs.readdirSync(path.join(FOLDER, folder), { recursive: true, withFileTypes: true });

test('every area has its agents, and every agent an area, a name and an id of its own', () => {
  const { areas, agents } = file;
  for (const [values, what] of [
    [areas.map(({ id }) => id), 'areas'],
    [areas.map(({ name }) => name), 'names of areas'],
    [agents.map(({ id }) => id), 'agents'],
    [agents.map(({ name }) => name), 'names of agents'],
  ])
    once(values, what);
  const used = new Set(agents.map(({ area }) => area));
  assert.deepEqual(
    areas.map(({ id }) => id),
    [...used],
    'the agents are in the order of the areas, and no area is empty',
  );
});

test('every agent can be made a profile as it is', () => {
  for (const row of file.agents) {
    assert.match(row.id, ID);
    assert.ok(row.name && row.name.length <= profile.AGENT_NAME_MAX, `${row.id}: name`);
    assert.ok(row.role && row.role.length <= profile.AGENT_ROLE_MAX, `${row.id}: role`);
    assert.ok(profile.AGENT_ICONS.includes(row.icon), `${row.id}: icon ${row.icon}`);
    assert.ok(profile.AGENT_COLORS.includes(row.color), `${row.id}: color ${row.color}`);
    assert.ok(row.from === null || /^[\w./-]+\.md$/.test(row.from), `${row.id}: from`);
    once(row.skills, `the skills of ${row.id}`);
    assert.ok(row.skills.length <= MOST_SKILLS, `${row.id}: ${row.skills.length} skills`);
    const { instructions } = catalog.agent(row.id);
    assert.ok(instructions.startsWith(`# ${row.name}\n`), `${row.id}: its text starts with its name`);
    assert.ok(instructions.length <= profile.AGENT_INSTRUCTIONS_MAX, `${row.id}: ${instructions.length} characters`);
    // As a file that is no Markdown: its comments are in examples of code, where they are in sight.
    assert.deepEqual(checkFiles([{ path: 'instructions', text: instructions }]), [], row.id);
    assert.doesNotMatch(instructions, /\p{Emoji_Presentation}|\uFE0F/u, `${row.id}: an emoji`);
  }
});

test('the texts of the agents and of the skills are those of the list, none missing and none more', () => {
  assert.deepEqual(fs.readdirSync(FOLDER).sort(), ['NOTICE.txt', 'agents', 'catalog.json', 'skills']);
  assert.deepEqual(fs.readdirSync(path.join(FOLDER, 'agents')).sort(), file.agents.map(({ id }) => `${id}.md`).sort());
  const names = file.skills.map(({ name }) => name);
  once(names, 'skills');
  assert.deepEqual(fs.readdirSync(path.join(FOLDER, 'skills')).sort(), [...names].sort());
  assert.deepEqual([...new Set(file.agents.flatMap(({ skills }) => skills))].sort(), [...names].sort(), 'every skill is of an agent');
});

test('every skill can be given to an agent as it is: its words, its files, and nothing that is left out of the app', () => {
  const warnings = {};
  for (const { name } of file.skills) {
    assert.ok(knowledge.isAgentSkillName(name), name);
    const { data } = readFrontmatter(read('skills', name, 'SKILL.md'));
    assert.deepEqual(Object.keys(data).sort(), ['description', 'name'], `${name}: its front matter`);
    assert.equal(data.name, name);
    const { words } = catalog.skill(name);
    assert.ok(words.description && words.description.length <= knowledge.AGENT_SKILL_DESCRIPTION_MAX, `${name}: description`);
    assert.ok(words.body && words.body.length <= knowledge.AGENT_SKILL_BODY_MAX, `${name}: ${words.body.length} characters`);
    assert.equal(readSkillFiles(words.files).length, words.files.length);
    const found = [...checkSkill(words.description, words.body), ...checkFiles(words.files)];
    if (found.length) warnings[name] = found;
  }
  assert.deepEqual(warnings, READ);
});

const mark = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
const marks = (rows) => Object.fromEntries(rows.sort(([a], [b]) => (a < b ? -1 : 1)));

test('no text changed since it was read: one that did is read whole again, then its new mark goes in the fixture', () => {
  const agents = marks(file.agents.map(({ id }) => [id, mark(catalog.agent(id).instructions)]));
  const skills = marks(file.skills.map(({ name }) => [name, mark(catalog.skill(name).words)]));
  assert.deepEqual({ agents, skills }, MARKS);
});

test('every file is a text, with a name that every system and the packer take', () => {
  for (const entry of under('skills').filter((one) => one.isFile())) {
    const at = path.join(entry.parentPath, entry.name);
    const [, ...inside] = path.relative(path.join(FOLDER, 'skills'), at).split(path.sep);
    assert.ok(entry.name === 'SKILL.md' || isSkillPath(inside.join('/')), at);
    const bytes = fs.readFileSync(at);
    assert.ok(bytes.equals(Buffer.from(bytes.toString('utf8'), 'utf8')) && !bytes.includes(0), `${at}: not a text in UTF-8`);
    assert.ok(!bytes.includes('\r'), `${at}: lines end with CR`);
  }
});

/** Without its code, where brackets and parentheses are something else. */
function prose(text) {
  let fence = '';
  const lines = text.split('\n').filter((line) => {
    const mark = /^\s*(```+|~~~+)/.exec(line)?.[1] ?? '';
    if (!fence) fence = mark;
    else if (mark.startsWith(fence)) {
      fence = '';
      return false;
    }
    return !fence;
  });
  return lines.join('\n').replaceAll(/`[^`\n]*`/g, '');
}

/** The files its links lead to: no address, no place in the same page. */
const linked = (text) =>
  prose(text)
    .split('](')
    .slice(1)
    .map((rest) => rest.split(/[)\s#]/, 1)[0])
    .filter((target) => target && !target.includes(':') && !target.startsWith('/'));

test('a link of a skill to a file of its own finds it', () => {
  const missing = [];
  for (const entry of under('skills').filter((one) => one.isFile() && one.name.endsWith('.md'))) {
    const at = path.join(entry.parentPath, entry.name);
    const lost = linked(fs.readFileSync(at, 'utf8')).filter((target) => !fs.existsSync(path.join(entry.parentPath, decodeURI(target))));
    missing.push(...lost.map((target) => `${path.relative(FOLDER, at)} → ${target}`));
  }
  assert.deepEqual(missing, []);
});

test('every skill says where it is from and under which licence, and the notices of the app have each repository', () => {
  assert.match(file.upstream.repository, /^https:\/\/github\.com\/[^/]+\/[^/]+$/);
  assert.match(file.upstream.commit, /^[0-9a-f]{40}$/);
  assert.match(read('NOTICE.txt'), /Permission is hereby granted, free of charge/);
  const works = licenses.components(FOLDER);
  for (const skill of file.skills) {
    if (!skill.source) {
      // Written for Axiboard: under the app's own licence, with no upstream repository or LICENSE.txt of its own.
      assert.equal(skill.license, 'GPL-3.0-only', skill.name);
      assert.ok(!fs.existsSync(path.join(FOLDER, 'skills', skill.name, 'LICENSE.txt')), `${skill.name}: a first-party skill has no LICENSE.txt`);
      continue;
    }
    const text = read('skills', skill.name, 'LICENSE.txt');
    assert.ok(text.includes(`Source: ${skill.source}\n`) && text.includes(`License: ${skill.license}\n`), skill.name);
    const repository = licenses.repositoryOf(skill);
    assert.ok(
      works.some((work) => work.name === repository && work.license === skill.license && work.text === licenses.licenceOf(FOLDER, skill.name)),
      skill.name,
    );
  }
});

test('every agent of the catalog becomes a profile with its skills, approved and on', () => {
  const { agents } = createAgentWorld(catalog);
  for (const { id, name, skills } of file.agents) {
    const made = agents.adopt(id);
    assert.equal(made.name, name);
    const given = agents.knowledge.skillBook.list(made.id);
    assert.deepEqual(given.map((skill) => skill.name).sort(), [...skills].sort(), id);
    assert.ok(
      given.every((skill) => skill.on && skill.approvedHash && !skill.proposal),
      id,
    );
  }
});
